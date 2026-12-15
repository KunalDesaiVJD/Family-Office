// Deposits, withdrawals and Angel's quarterly settlement, read from Angel's
// own ledger so nobody has to type them into the Funds Register. SmartAPI has
// no endpoint for these movements (getRMS gives only the balance), so the
// ledger statement is the source. Pure: the engine importer applies the plan.

// Relative import: the office PC engine bundles this file without path aliases.
import { classifyLedgerEntry } from "../ledger/statement";

export const LEDGER_REPORTER = "angel-ledger";
const REF = "angel-ledger:";

export interface LedgerCashLine {
  date: string; // YYYY-MM-DD
  description: string;
  debit: number;
  credit: number;
  isOpening?: boolean;
}

export interface ExistingTransfer {
  id: string;
  direction: "PAY_IN" | "PAY_OUT";
  amount: number;
  transferDate: string; // YYYY-MM-DD
  reference: string | null;
  note: string | null;
}

export interface NewTransfer {
  direction: "PAY_IN" | "PAY_OUT";
  amount: number;
  transferDate: string;
  mode: string;
  reference: string;
  note: string;
}

export interface LedgerFundsPlan {
  /** User-reported entries that Angel's ledger confirms. */
  confirm: { id: string; note: string }[];
  /** Movements in the ledger that nobody reported. */
  create: NewTransfer[];
}

const days = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

function modeOf(description: string, direction: "PAY_IN" | "PAY_OUT"): string {
  const d = description.toLowerCase();
  if (/running a\/?c|running account|quarterly settlement|\bras\b/.test(d)) return "Quarterly settlement";
  for (const m of ["NEFT", "RTGS", "IMPS", "UPI", "Cheque"]) if (d.includes(m.toLowerCase())) return m;
  return direction === "PAY_IN" ? "Deposit" : "Payout";
}

/**
 * Match every pay-in and payout line of a ledger with the Funds Register.
 * A reported entry with the same direction and amount within `windowDays`
 * is confirmed; anything else is added. Re-importing the same ledger adds
 * nothing, because each line carries a stable reference.
 */
export function planLedgerFunds(lines: LedgerCashLine[], existing: ExistingTransfer[], windowDays = 3): LedgerFundsPlan {
  const plan: LedgerFundsPlan = { confirm: [], create: [] };
  const used = new Set<string>();
  const seen = new Map<string, number>();
  const known = (ref: string) => existing.some((e) => e.reference === ref || (e.note ?? "").includes(ref));

  for (const line of [...lines].sort((a, b) => a.date.localeCompare(b.date))) {
    if (line.isOpening) continue;
    const type = classifyLedgerEntry(line.description, line.debit, line.credit);
    if (type !== "FUNDS_IN" && type !== "PAYOUT") continue;
    const direction = type === "FUNDS_IN" ? "PAY_IN" : "PAY_OUT";
    const amount = Math.round((direction === "PAY_IN" ? line.credit : line.debit) * 100) / 100;
    if (!(amount > 0)) continue;
    const base = `${REF}${line.date}:${direction}:${amount.toFixed(2)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const ref = `${base}:${n}`;
    if (known(ref)) continue;

    const match = existing.find(
      (e) =>
        !used.has(e.id) &&
        !(e.reference ?? "").startsWith(REF) &&
        !(e.note ?? "").includes(REF) &&
        e.direction === direction &&
        Math.abs(e.amount - amount) < 0.5 &&
        days(e.transferDate, line.date) <= windowDays,
    );
    if (match) {
      used.add(match.id);
      plan.confirm.push({ id: match.id, note: `Confirmed by Angel's ledger on ${line.date} (${ref}).` });
    } else {
      plan.create.push({
        direction,
        amount,
        transferDate: line.date,
        mode: modeOf(line.description, direction),
        reference: ref,
        note: `From Angel's ledger: ${line.description.slice(0, 200)}`,
      });
    }
  }
  return plan;
}
