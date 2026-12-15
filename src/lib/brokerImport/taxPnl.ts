// Angel "client tax P&L statement" (<code>-client-taxpnl-statement-*.xlsx).
// Sheets: Summary, Equity trade details, Derivatives trade details, Non trade
// charges, Dividend report. Takes plain cell values so it stays pure.
import type { ParsedDividend, ParsedOpenHolding, ParsedRealisedRow, ParsedTaxPnl } from "./types";
import { dmyToIso, financialYearOf, num0, round2, toNumber } from "./text";

export interface SheetRows {
  name: string;
  rows: unknown[][];
}

const cell = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object" && v && "result" in v) return cell((v as { result: unknown }).result);
  if (typeof v === "object" && v && "richText" in v) {
    return (v as { richText: { text: string }[] }).richText.map((r) => r.text).join("");
  }
  return String(v).trim();
};

const clean = (row: unknown[]): string[] => row.map(cell);
const filled = (row: string[]) => row.filter((c) => c !== "");

const hasClientId = (sheet: SheetRows) => sheet.rows.slice(0, 15).some((r) => /^Client Id$/i.test(cell(r[0])));
/** Sheets that list realised trades: "... Trade Details" (current format) or "Equity P&L" / "F&O P&L" (older). */
const isTradeSheet = (sheet: SheetRows) => /trade details|p&l/i.test(sheet.name);

export function isTaxPnl(sheets: SheetRows[]): boolean {
  return sheets.some(hasClientId) && sheets.some(isTradeSheet);
}

function categoryOf(section: string, sheet: string): ParsedRealisedRow["category"] | "SKIP" {
  // Not realised: open holdings, open sells, quantity break-up, off-market transfers.
  if (/open holding|open sell|qty breakup|transfer|unrealis/i.test(section)) return "SKIP";
  if (/buyback/i.test(section)) return "BUYBACK";
  if (/intraday|speculat/i.test(section) && !/non speculat/i.test(section)) return "INTRADAY";
  if (/future/i.test(section)) return "FUTURES";
  if (/option/i.test(section)) return "OPTIONS";
  if (/deriv|f&o/i.test(sheet)) return "FUTURES";
  if (/delivery|equity|bond|sgb/i.test(section + sheet)) return "DELIVERY";
  return "OTHER";
}

const find = (row: Record<string, string>, ...patterns: RegExp[]): string => {
  for (const p of patterns) {
    const k = Object.keys(row).find((h) => p.test(h));
    if (k && row[k] !== "") return row[k];
  }
  return "";
};

/** Rows of a trade-details sheet, section by section (header row then data until "Sub total"). */
function realisedRows(sheet: SheetRows): ParsedRealisedRow[] {
  const out: ParsedRealisedRow[] = [];
  let section = "";
  let major = "";
  let header: string[] | null = null;
  for (const sheetRow of sheet.rows) {
    const row = clean(sheetRow);
    const present = filled(row);
    if (present.length === 0) continue;
    if (/^(sub\s*)?total$/i.test(present[0])) {
      header = null;
      continue;
    }
    if (/^(ISIN|Segment|Scrip Symbol)$/i.test(row[0] ?? "") && present.length >= 5) {
      header = row;
      continue;
    }
    if (!header) {
      // Section titles are merged across the row, so every cell repeats them.
      if (new Set(present).size === 1) {
        section = present[0];
        if (/^(Futures|Options)$/i.test(section)) major = section;
      }
      continue;
    }
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      if (h) rec[h] = row[i] ?? "";
    });
    const symbol = find(rec, /^Scrip Name$/i, /^Scrip Symbol$/i, /^Symbol/i);
    if (!symbol) continue;
    const qty = Math.abs(num0(find(rec, /^Qty$/i, /^Quantity$/i)));
    const longTerm = num0(find(rec, /Long term/i));
    const shortTerm = num0(find(rec, /Short term/i));
    const netPnl = num0(find(rec, /Net Profit/i, /Taxable P&L/i, /^Net PnL$/i));
    const category = categoryOf(`${major} ${section}`, sheet.name);
    if (category === "SKIP") continue;
    const values: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(rec)) values[k] = Number.isNaN(toNumber(v)) ? v : toNumber(v);
    out.push({
      section: [major, section].filter(Boolean).join(" · ") || sheet.name,
      category: find(rec, /Option Type|Strike/i) ? "OPTIONS" : category,
      isin: find(rec, /^ISIN$/i) || undefined,
      symbol,
      quantity: qty,
      buyDate: dmyToIso(find(rec, /^Buy Date$/i, /^Transaction Date$/i)) ?? undefined,
      sellDate: dmyToIso(find(rec, /^Sell Date$/i, /^Buyback Date$/i, /^Transaction Date$/i)) ?? undefined,
      buyValue: num0(find(rec, /^Buy Value$/i, /^Buy price$/i)),
      sellValue: num0(find(rec, /^Sell Value$/i, /^Buyback Value$/i, /^Sell price$/i)),
      charges: num0(find(rec, /Charges/i)),
      stt: num0(find(rec, /^STT$/i)),
      netPnl,
      longTerm,
      shortTerm,
      purchaseType: find(rec, /Purchase Type/i) || undefined,
      raw: values,
    });
  }
  return out;
}

function dividends(sheet: SheetRows): ParsedDividend[] {
  const out: ParsedDividend[] = [];
  let header: string[] | null = null;
  for (const raw of sheet.rows) {
    const row = clean(raw);
    if (/^ISIN$/i.test(row[0] ?? "")) {
      header = row;
      continue;
    }
    if (!header || /^sub\s*total/i.test(row[0] ?? "")) {
      if (header) header = null;
      continue;
    }
    const rec: Record<string, string> = {};
    header.forEach((h, i) => (rec[h] = row[i] ?? ""));
    const date = dmyToIso(find(rec, /Dividend Date/i));
    const symbol = find(rec, /Scrip Name/i);
    if (!date || !symbol) continue;
    out.push({
      isin: find(rec, /^ISIN$/i) || undefined,
      symbol,
      date,
      quantity: num0(find(rec, /^Qty$/i)),
      rate: num0(find(rec, /Dividend Rate/i)),
      amount: num0(find(rec, /Dividend Amount/i)),
    });
  }
  return out;
}

/**
 * "Open Holdings as of dd/mm/yyyy" (quantity, cost, closing rate, short- and
 * long-term unrealised P&L) joined with "Qty Breakup" (long- and short-term
 * quantity) by ISIN or scrip name.
 */
export function openHoldingRows(sheet: SheetRows): ParsedOpenHolding[] {
  const byKey = new Map<string, ParsedOpenHolding>();
  const breakup = new Map<string, { lt: number; st: number }>();
  let section = "";
  let asOf = "";
  let header: string[] | null = null;
  for (const raw of sheet.rows) {
    const row = clean(raw);
    const present = filled(row);
    if (present.length === 0) {
      header = null;
      continue;
    }
    if (/^(sub\s*)?total$/i.test(present[0])) {
      header = null;
      continue;
    }
    if (/^ISIN$/i.test(row[0] ?? "") && present.length >= 4) {
      header = row;
      continue;
    }
    // A section title ("Open Holdings as of dd/mm/yyyy") repeats one value
    // across the row. Angel puts it straight under the previous section's
    // header when that section is empty, so it also ends that section.
    if (new Set(present).size === 1) {
      header = null;
      section = present[0];
      const m = /open holdings? as (?:of|on)\s+(\d{1,2}[/-]\d{1,2}[/-]\d{4})/i.exec(section);
      if (m) asOf = dmyToIso(m[1]) ?? asOf;
      continue;
    }
    if (!header) continue;
    const rec: Record<string, string> = {};
    header.forEach((h, i) => {
      if (h) rec[h] = row[i] ?? "";
    });
    const symbol = find(rec, /^Scrip Name$/i, /^Scrip Symbol$/i);
    if (!symbol) continue;
    const isin = find(rec, /^ISIN$/i) || undefined;
    const key = isin ?? symbol;
    if (/open holding/i.test(section)) {
      byKey.set(key, {
        asOf,
        isin,
        symbol,
        quantity: Math.abs(num0(find(rec, /^Quantity$/i, /^Qty$/i))),
        avgBuyPrice: num0(find(rec, /Avg Buy Price/i)),
        buyValue: num0(find(rec, /^Buy Value$/i)),
        closingRate: num0(find(rec, /Closing rate/i, /Closing price/i)),
        stUnrealised: num0(find(rec, /Short term Unrealised/i)),
        ltUnrealised: num0(find(rec, /Long term Unrealised/i)),
        ltQty: 0,
        stQty: 0,
      });
    } else if (/qty breakup/i.test(section)) {
      breakup.set(key, { lt: num0(find(rec, /Long term quantity/i)), st: num0(find(rec, /Short term quantity/i)) });
    }
  }
  const out: ParsedOpenHolding[] = [];
  for (const [key, h] of byKey) {
    const b = breakup.get(key);
    if (b) {
      h.ltQty = b.lt;
      h.stQty = b.st;
    } else {
      // No breakup: the side with unrealised P&L tells which bucket the shares are in.
      h.ltQty = h.ltUnrealised !== 0 && h.stUnrealised === 0 ? h.quantity : 0;
      h.stQty = h.quantity - h.ltQty;
    }
    if (h.quantity > 0) out.push(h);
  }
  return out;
}

export function parseTaxPnl(sheets: SheetRows[]): ParsedTaxPnl {
  const summarySheet = sheets.find((s) => /summary/i.test(s.name)) ?? sheets.find(hasClientId) ?? sheets[0];
  const info: Record<string, string> = {};
  const summary: Record<string, number> = {};
  for (const raw of summarySheet.rows) {
    const values = filled(clean(raw));
    if (values.length < 2) continue;
    const [label, value] = values;
    info[label] = value;
    const n = toNumber(value);
    if (!Number.isNaN(n)) summary[label.replace(/\s+/g, " ").trim()] = round2(n);
  }
  const realised: ParsedRealisedRow[] = [];
  let divs: ParsedDividend[] = [];
  const openHoldings: ParsedOpenHolding[] = [];
  for (const sheet of sheets) {
    if (isTradeSheet(sheet)) realised.push(...realisedRows(sheet));
    if (/equity/i.test(sheet.name) && isTradeSheet(sheet)) openHoldings.push(...openHoldingRows(sheet));
    if (/dividend/i.test(sheet.name)) divs = dividends(sheet);
  }
  const fy = (info["Financial Year"] ?? "").trim();
  const fyShort = /^(\d{4})-(\d{4})$/.exec(fy);
  const periodFrom = dmyToIso(info["From Date"] ?? "") ?? "";
  return {
    kind: "TAX_PNL",
    clientCode: (info["Client Id"] ?? "").toUpperCase(),
    clientName: info["Client Name"] ?? "",
    financialYear: fyShort ? `${fyShort[1]}-${fyShort[2].slice(2)}` : fy || (periodFrom ? financialYearOf(periodFrom) : ""),
    periodFrom,
    periodTo: dmyToIso(info["To Date"] ?? "") ?? "",
    summary,
    realised,
    dividends: divs,
    openHoldings: openHoldings.map((h) => ({ ...h, asOf: h.asOf || (dmyToIso(info["To Date"] ?? "") ?? "") })),
  };
}
