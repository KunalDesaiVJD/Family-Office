// Account statement from Angel's ledger rows: one account and one book at a
// time, oldest first, with the opening balance for the period, period totals
// and the closing balance. Pure, so the page, the export and tests share it.
//
// Angel's convention: balance = previous balance - debit + credit. A positive
// balance is money Angel holds for the client (Cr); negative is owed to Angel (Dr).

export type LedgerEntryType = "TRADES" | "FUNDS_IN" | "PAYOUT" | "CHARGES" | "DIVIDEND" | "CORPORATE" | "OTHER";

export const LEDGER_TYPE_LABEL: Record<LedgerEntryType, string> = {
  TRADES: "Trades and bills",
  FUNDS_IN: "Funds in",
  PAYOUT: "Payouts",
  CHARGES: "Charges and interest",
  DIVIDEND: "Dividends",
  CORPORATE: "Corporate actions",
  OTHER: "Other",
};

export interface LedgerRowInput {
  id: string;
  date: string; // YYYY-MM-DD
  sequence: number;
  exchange: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  isOpening: boolean;
}

export interface StatementRow extends LedgerRowInput {
  type: LedgerEntryType;
}

export interface Statement {
  from: string;
  to: string;
  opening: number;
  closing: number;
  totalDebit: number;
  totalCredit: number;
  /** Every row in the period after the type and search filters, oldest first. */
  rows: StatementRow[];
  /** Rows in the period before filters (for counts). */
  periodCount: number;
  /** Rows whose balance does not follow from the row above: a statement may be missing. */
  breaks: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Recognise what an Angel ledger line is from its words and direction. */
export function classifyLedgerEntry(description: string, debit: number, credit: number): LedgerEntryType {
  const d = description.toLowerCase();
  if (/dividend/.test(d)) return "DIVIDEND";
  if (/buy ?back|rights|ipo|offer for sale|ofs\b|bonus/.test(d)) return "CORPORATE";
  if (/charge|\bdp\b|\bamc\b|interest|\bgst\b|stamp|penalty|\bfees?\b|delayed payment|annual maintenance/.test(d)) return "CHARGES";
  // Angel's quarterly (running account) settlement returns unused funds to the bank.
  if (/running a\/?c|running account|quarterly settlement|\bras\b/.test(d)) return debit > 0 ? "PAYOUT" : credit > 0 ? "FUNDS_IN" : "OTHER";
  if (/trade|bill|settlement|\bstt\b|obligation|m2m|mark to market|premium/.test(d)) return "TRADES";
  if (/payout|withdraw|paid to (your )?bank|transferred to bank|refund to bank/.test(d)) return "PAYOUT";
  if (/fund|neft|rtgs|imps|upi|cheque|pay ?in|bank|received|deposit|razorpay|net ?banking/.test(d)) return credit > 0 ? "FUNDS_IN" : debit > 0 ? "PAYOUT" : "OTHER";
  return "OTHER";
}

/** First and last day of the Indian financial year that contains `iso`. */
export function financialYear(iso: string): { from: string; to: string; label: string } {
  const [y, m] = iso.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}-04-01`, to: `${start + 1}-03-31`, label: `FY ${start}-${String((start + 1) % 100).padStart(2, "0")}` };
}

/** First and last day of the calendar month that contains `iso`. */
export function monthOf(iso: string): { from: string; to: string } {
  const [y, m] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

const byDate = (a: LedgerRowInput, b: LedgerRowInput) => a.date.localeCompare(b.date) || a.sequence - b.sequence;

/**
 * Build the statement for one account and book. `rows` may be in any order.
 * Opening balance rows are not shown as entries; they only seed the opening.
 */
export function buildStatement(
  rows: readonly LedgerRowInput[],
  period: { from: string; to: string },
  filter: { type?: LedgerEntryType | ""; query?: string } = {},
): Statement {
  const sorted = [...rows].sort(byDate);
  const entries = sorted.filter((r) => !r.isOpening);
  const before = entries.filter((r) => r.date < period.from);
  const inPeriod = entries.filter((r) => r.date >= period.from && r.date <= period.to);

  let opening: number;
  if (before.length) {
    opening = before[before.length - 1].balance;
  } else {
    // No earlier entry: Angel's printed opening balance on or before the start,
    // else work back from the first entry in the period.
    const printed = sorted.filter((r) => r.isOpening && r.date <= period.from).pop() ?? sorted.find((r) => r.isOpening && r.date >= period.from && (!inPeriod[0] || r.date <= inPeriod[0].date));
    opening = printed ? printed.balance : inPeriod[0] ? round2(inPeriod[0].balance + inPeriod[0].debit - inPeriod[0].credit) : 0;
  }

  let breaks = 0;
  let running = opening;
  for (const r of inPeriod) {
    const expected = round2(running - r.debit + r.credit);
    if (Math.abs(expected - r.balance) > 0.5) breaks++;
    running = r.balance;
  }

  const closing = inPeriod.length ? inPeriod[inPeriod.length - 1].balance : opening;
  const typed: StatementRow[] = inPeriod.map((r) => ({ ...r, type: classifyLedgerEntry(r.description, r.debit, r.credit) }));
  const q = filter.query?.trim().toLowerCase() ?? "";
  const shown = typed.filter((r) => (!filter.type || r.type === filter.type) && (!q || r.description.toLowerCase().includes(q) || r.exchange.toLowerCase().includes(q)));

  return {
    from: period.from,
    to: period.to,
    opening: round2(opening),
    closing: round2(closing),
    totalDebit: round2(inPeriod.reduce((s, r) => s + r.debit, 0)),
    totalCredit: round2(inPeriod.reduce((s, r) => s + r.credit, 0)),
    rows: shown,
    periodCount: inPeriod.length,
    breaks,
  };
}

/** "12,34,567.80 Cr" or "5,000.00 Dr": Angel's sign as the words accountants use. */
export function drCr(balance: number): string {
  const abs = Math.abs(balance).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (Math.abs(balance) < 0.005) return "0.00";
  return `${abs} ${balance > 0 ? "Cr" : "Dr"}`;
}

/** Amount with paise and Indian grouping, blank for zero. */
export function amount(n: number): string {
  return n ? n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
}
