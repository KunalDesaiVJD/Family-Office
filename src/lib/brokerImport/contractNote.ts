// Angel "contract note cum tax invoice" (CN_<code>_<ddmmyyyy>.pdf, usually
// inside SMIR-<code>-contract-note-*.zip). Gives every trade with order and
// trade numbers, and the day's levies per exchange segment.
import type { ParsedContractNote, ParsedObligation, ParsedTrade, TextLine } from "./types";
import { allText, dmyToIso, findClientCode, findClientName, round2, toNumber, tokens } from "./text";

export function isContractNote(text: string): boolean {
  return /CONTRACT NOTE CUM TAX INVOICE/i.test(text);
}

const EXCH = "(NSE|BSE|MCX|NCDEX|MSEI)";
const key = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");

const levies = (o: ParsedObligation) =>
  o.stt + o.cgst + o.sgst + o.igst + o.exchangeCharges + o.sebiFees + o.stampDuty + o.ipfCharges + o.otherCharges;

/**
 * One "Obligation Details" row. Angel prints Pay In/Pay Out, STT, taxable
 * value, then CGST and SGST (intra-state) or IGST, exchange transaction
 * charges, SEBI fees, stamp duty, IPF, other charges and, on current notes,
 * the net amount. The layout is chosen so the levies add up to that net
 * amount (net = pay-in/pay-out less every levy); a column count alone is
 * ambiguous (11 numbers is CGST+SGST with the net amount, or CGST+SGST+IGST
 * without it).
 */
function obligationFrom(exchange: string, n: number[]): ParsedObligation | null {
  const base = { exchange, payInPayOut: n[0], stt: n[1], taxableValue: n[2] };
  const layouts: ((v: number[]) => ParsedObligation)[] = [];
  const cs = (v: number[]): ParsedObligation => ({ ...base, cgst: v[3], sgst: v[4], igst: 0, exchangeCharges: v[5], sebiFees: v[6], stampDuty: v[7], ipfCharges: v[8], otherCharges: v[9] });
  const csi = (v: number[]): ParsedObligation => ({ ...base, cgst: v[3], sgst: v[4], igst: v[5], exchangeCharges: v[6], sebiFees: v[7], stampDuty: v[8], ipfCharges: v[9], otherCharges: v[10] });
  const ig = (v: number[]): ParsedObligation => ({ ...base, cgst: 0, sgst: 0, igst: v[3], exchangeCharges: v[4], sebiFees: v[5], stampDuty: v[6], ipfCharges: v[7], otherCharges: v[8] });
  // With the net amount last: try each layout and keep the one that adds up.
  const net = n[n.length - 1];
  const addsUp = (o: ParsedObligation) => Math.abs(o.payInPayOut - levies(o) - net) <= 0.05;
  if (n.length === 11) layouts.push(cs);
  if (n.length === 12) layouts.push(csi);
  if (n.length === 10) layouts.push(ig);
  for (const make of layouts) {
    const o = make(n);
    if (addsUp(o)) return o;
  }
  // Without the net amount.
  if (n.length >= 11) return csi(n);
  if (n.length === 10) return cs(n);
  if (n.length === 9) return ig(n);
  return null;
}

function productOf(flag: string, segment: string): string {
  if (/FO|F&O|FUT|OPT|DERIV|COMM|CURR|CD/i.test(segment)) return "FNO";
  if (flag === "I") return "INTRADAY";
  return "DELIVERY";
}

export function parseContractNote(lines: TextLine[]): ParsedContractNote {
  const text = allText(lines);
  const flat = text.replace(/\s+/g, " ");
  const contractNoteNo = /Contract Note No\s*:?\s*(\d+)/i.exec(flat)?.[1] ?? "";
  const tradeDate = dmyToIso(/Trade Date\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i.exec(flat)?.[1] ?? "") ?? "";
  const totalBrokerage = toNumber(/Total Brokerage\s*=\s*(-?[\d,.]+)/i.exec(flat)?.[1] ?? "0") || 0;

  const obligations: ParsedObligation[] = [];
  const trades: (ParsedTrade & { section: string })[] = [];
  let section = { exchange: "", segment: "", settlementNo: "" };
  let isinFrom = 0;
  let inAnnexure = false;
  let pendingText = "";
  let continuation: ParsedTrade | null = null;

  for (const line of lines) {
    const cells = tokens(line);
    if (cells.length === 0) continue;
    const joined = cells.map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();

    if (/^Annexure$/i.test(joined)) inAnnexure = true;

    // Obligation details: "BSE-CAPITAL -30815.79 31.00 ..."
    const ob = new RegExp(`^${EXCH}\\s*-\\s*([A-Z&/ ]+?)\\s+(-?[\\d,]+\\.\\d+.*)$`, "i").exec(joined);
    if (ob && !inAnnexure) {
      const numbers = ob[3].split(" ").map(toNumber);
      if (numbers.every((n) => !Number.isNaN(n))) {
        const o = obligationFrom(`${ob[1].toUpperCase()}-${ob[2].trim().toUpperCase()}`, numbers);
        if (o) obligations.push(o);
      }
      continue;
    }

    // Annexure section: "BSE - CAPITAL - MKTROLLING (2627750 - RD - ...)",
    // "NSE - FUTURES - REF. NO: 2991791"
    const sec = new RegExp(`^${EXCH}\\s*-\\s*([A-Z&/ ]+?)\\s+-\\s+(.*)$`, "i").exec(joined);
    if (sec && inAnnexure) {
      const settlementNo = /\((\d+)/.exec(sec[3])?.[1] ?? /REF\.?\s*NO\.?\s*:?\s*(\d+)/i.exec(sec[3])?.[1] ?? "";
      section = { exchange: sec[1].toUpperCase(), segment: sec[2].trim().toUpperCase(), settlementNo };
      pendingText = "";
      isinFrom = trades.length;
      continue;
    }

    const isin = /ISIN\s*:\s*([A-Z]{2}[A-Z0-9]{9}\d)/i.exec(joined);
    if (isin) {
      for (let i = isinFrom; i < trades.length; i++) trades[i].isin ??= isin[1].toUpperCase();
      isinFrom = trades.length;
      continue;
    }

    // Trade row. Derivative rows print the contract on the lines above and
    // below instead of inline.
    const t =
      /^(\d{5,})\s+(\d{1,2}:\d{2}:\d{2})\s+(?:(\S+)\s+)?(\d{1,2}:\d{2}:\d{2})\s+(?:(.+?)\s+)?(BUY|SELL)\s+(-?\d+)\s*([A-Z])?\s+(-?[\d.,]+)\s+(-?[\d.,]+)\s+(-?[\d.,]+)/i.exec(
        joined,
      );
    if (t && section.exchange) {
      const quantity = Math.abs(toNumber(t[7]));
      const price = toNumber(t[9]);
      const netRate = toNumber(t[11]);
      // Some segments print brokerage only inside the net rate.
      const perUnit = toNumber(t[10]) || Math.abs(netRate - price);
      const inline = (t[5] ?? "").trim();
      const symbol = inline || pendingText;
      trades.push({
        section: key(`${section.exchange}${section.segment}`),
        tradeDate,
        tradeTime: t[4],
        exchange: section.exchange,
        segment: section.segment,
        symbol,
        scripName: symbol,
        side: /^B/i.test(t[6]) ? "BUY" : "SELL",
        quantity,
        price,
        netRate,
        brokerage: round2(perUnit * quantity),
        otherCharges: 0,
        product: productOf((t[8] ?? "").toUpperCase(), section.segment),
        orderNo: t[1],
        // Buyback rows print the trade number wrapped around the row; use the order number.
        tradeNo: t[3] ?? t[1],
        settlementNo: section.settlementNo,
        contractNoteNo,
      });
      continuation = inline ? null : trades[trades.length - 1];
      pendingText = "";
      continue;
    }

    if (inAnnexure && section.exchange && !/^\(NET TOTAL\)/i.test(joined) && !cells.some((c) => /^-?[\d,]+\.\d+$/.test(c.text))) {
      if (continuation) {
        // "24000.00 PE (BT)" under the trade completes its contract name.
        continuation.symbol = `${continuation.symbol} ${joined.replace(/\s*\([A-Z]{1,3}\)\s*$/, "")}`.trim();
        continuation.scripName = continuation.symbol;
        continuation = null;
      } else {
        pendingText = joined;
      }
      continue;
    }
    if (/^\(NET TOTAL\)/i.test(joined)) {
      pendingText = "";
      continuation = null;
    }
  }

  // Spread each segment's levies over its trades by traded value.
  for (const o of obligations) {
    const own = trades.filter((t) => t.section === key(o.exchange));
    const gross = own.reduce((s, t) => s + t.quantity * t.price, 0);
    if (!gross) continue;
    for (const t of own) t.otherCharges = round2((levies(o) * t.quantity * t.price) / gross);
  }

  const settlement = /SETTLEMENT\s*DATE\s*(\d{2}\/\d{2}\/\d{4})|(\d{2}\/\d{2}\/\d{4})\s*DATE/i.exec(flat);
  return {
    kind: "CONTRACT_NOTE",
    clientCode: findClientCode(text),
    clientName: findClientName(text),
    contractNoteNo,
    tradeDate,
    settlementDate: settlement ? dmyToIso(settlement[1] ?? settlement[2]) ?? undefined : undefined,
    totalBrokerage,
    obligations,
    trades: trades.map(({ section: _section, ...trade }) => trade),
  };
}
