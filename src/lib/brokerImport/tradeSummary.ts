// Angel "date wise trade report summary cum bill report"
// (SMIR-<code>-trade-report-summary---datewise-*.pdf). One row per scrip per
// day with average buy and sell rates and the day's charges.
import type { ParsedTrade, ParsedTradeSummary, TextCell, TextLine } from "./types";
import { allText, dmyToIso, findClientCode, findClientName, isNumber, monthDayYearToIso, round2, toNumber, tokens } from "./text";

export function isTradeSummary(text: string): boolean {
  return /date wise trade report summary/i.test(text);
}

/** The trailing numbers of a row; a lone "-" joins the number after it. */
function trailingNumbers(cells: TextCell[], count: number): { numbers: number[]; rest: TextCell[] } | null {
  const rest = [...cells];
  const numbers: number[] = [];
  while (rest.length && numbers.length < count) {
    const cell = rest[rest.length - 1];
    if (!isNumber(cell.text)) break;
    rest.pop();
    let value = toNumber(cell.text);
    if (rest.length && rest[rest.length - 1].text === "-") {
      rest.pop();
      value = -Math.abs(value);
    }
    numbers.unshift(value);
  }
  return numbers.length === count ? { numbers, rest } : null;
}

function productOf(name: string, segment: string): string {
  if (/FO$/i.test(segment)) return "FNO";
  if (/\(Delivery\)/i.test(name)) return "DELIVERY";
  if (/intraday|square\s*off|\(I\)/i.test(name)) return "INTRADAY";
  if (/FO|FUT|OPT|DERIV/i.test(segment)) return "FNO";
  return "OTHER";
}

interface Row {
  date: string;
  segment: string;
  settlementNo: string;
  name: string;
  code: string;
  codeX: number;
  page: number;
  n: number[];
}

export function parseTradeSummary(lines: TextLine[]): ParsedTradeSummary {
  const text = allText(lines);
  const period = /period from\s+(.+?\d{4})\s+TO\s+(.+?\d{4})/i.exec(text);
  const rows: Row[] = [];
  const dayTotals: ParsedTradeSummary["dayTotals"] = [];
  let date = "";
  let segment = "";
  let last: Row | null = null;

  for (const line of lines) {
    const cells = tokens(line);
    if (cells.length === 0) continue;
    const joined = cells.map((c) => c.text).join(" ");

    // "[Dt: 13/04/2026 ]-EQUITY" or "Dt: 01/06/2026-NSEFO"
    const header = /^\[?\s*Dt\s*:\s*(\d{2}\/\d{2}\/\d{4})\s*\]?\s*-?\s*([A-Z&]*)/i.exec(joined);
    if (header) {
      date = dmyToIso(header[1]) ?? "";
      segment = header[2] || "EQUITY";
      last = null;
      continue;
    }
    if (!date) continue;

    if (/^TOTAL$/i.test(cells[0].text)) {
      const parsed = trailingNumbers(cells.slice(1), 2);
      if (parsed) dayTotals.push({ date, segment, grandTotal: parsed.numbers[0], computed: 0 });
      last = null;
      continue;
    }

    if (/^\d{5,}$/.test(cells[0].text)) {
      const parsed = trailingNumbers(cells.slice(1), 9);
      if (!parsed || parsed.rest.length === 0) {
        last = null;
        continue;
      }
      const words = parsed.rest;
      const codeCell = words.length > 1 ? words[words.length - 1] : { x: -1, text: "" };
      const nameCells = words.length > 1 ? words.slice(0, -1) : words;
      const row: Row = {
        date,
        segment,
        settlementNo: cells[0].text,
        name: nameCells.map((c) => c.text).join(" "),
        code: codeCell.text,
        codeX: codeCell.x,
        page: line.page,
        n: parsed.numbers,
      };
      rows.push(row);
      last = row;
      continue;
    }

    // Derivatives: Symbol, Expiry, Inst type, "CE 23350.00", then 10 numbers
    // (closing rate before the grand total).
    if (/FO$/i.test(segment)) {
      const parsed = trailingNumbers(cells, 10);
      if (parsed && parsed.rest.length >= 2) {
        const [symbol, expiry = "", instType = "", option = ""] = parsed.rest.map((c) => c.text);
        const opt = /^(CE|PE)\s+([\d.]+)$/i.exec(option);
        const name = [instType, symbol.replace(/\s+BT$/i, ""), expiry, opt ? `${opt[2]} ${opt[1].toUpperCase()}` : option]
          .filter(Boolean)
          .join(" ");
        const n = parsed.numbers;
        rows.push({ date, segment, settlementNo: "", name, code: name, codeX: -1, page: line.page, n: [...n.slice(0, 7), n[8], n[9]] });
      }
      last = null;
      continue;
    }

    // Wrapped name or scrip code of the row above.
    if (last && last.page === line.page && !cells.some((c) => isNumber(c.text))) {
      for (const cell of cells) {
        if (last.codeX >= 0 && Math.abs(cell.x - last.codeX) < 12) last.code += cell.text;
        else last.name = `${last.name} ${cell.text}`;
      }
      continue;
    }
    last = null;
  }

  const trades: ParsedTrade[] = [];
  for (const r of rows) {
    const [buyQty, buyRate, sellQty, sellRate, brokerage, stt, other, grandTotal, ipf] = r.n;
    const total = dayTotals.find((d) => d.date === r.date && d.segment === r.segment);
    if (total) total.computed = round2(total.computed + grandTotal);
    const buyValue = buyQty * buyRate;
    const sellValue = sellQty * sellRate;
    const gross = buyValue + sellValue || 1;
    const levies = stt + other + ipf;
    const product = productOf(r.name, r.segment);
    const scripName = r.name.replace(/\((Delivery|Intraday)\)/gi, "").replace(/\s+/g, " ").trim();
    const base = {
      tradeDate: r.date,
      exchange: /^BS/i.test(r.segment) ? "BSE" : /^NS/i.test(r.segment) ? "NSE" : "",
      segment: r.segment,
      symbol: r.code || scripName,
      scripName,
      product,
      settlementNo: r.settlementNo,
    };
    if (buyQty > 0) {
      trades.push({
        ...base,
        side: "BUY",
        quantity: buyQty,
        price: buyRate,
        brokerage: round2((brokerage * buyValue) / gross),
        otherCharges: round2((levies * buyValue) / gross),
      });
    }
    if (sellQty > 0) {
      trades.push({
        ...base,
        side: "SELL",
        quantity: sellQty,
        price: sellRate,
        brokerage: round2((brokerage * sellValue) / gross),
        otherCharges: round2((levies * sellValue) / gross),
      });
    }
  }

  return {
    kind: "TRADE_SUMMARY",
    clientCode: findClientCode(text),
    clientName: findClientName(text),
    periodFrom: (period && monthDayYearToIso(period[1])) || rows[0]?.date || "",
    periodTo: (period && monthDayYearToIso(period[2])) || rows.at(-1)?.date || "",
    trades,
    dayTotals,
  };
}
