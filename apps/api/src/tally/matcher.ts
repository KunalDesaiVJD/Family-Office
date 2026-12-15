// Compares Angel One with Tally, one check per trade day, charge or fund
// movement, holding and broker balance. Pure: no database or network.
import { brokerEffect, ledgerKind, r2, resolveItem, type AngelLedgerRow, type CompanyLink, type CorporateAction, type TradeDay } from "./angelTallySync";
import type { TallyVoucher } from "./tallyClient";

export type CheckArea = "TRADE_DAY" | "CHARGE" | "FUNDS" | "HOLDING" | "BALANCE" | "PNL";
export type CheckStatus = "MATCHED" | "DIFFERENCE" | "WAITING";

export interface Check {
  area: CheckArea;
  key: string;
  date: string | null;
  label: string;
  angelValue: number | null;
  tallyValue: number | null;
  difference: number | null;
  status: CheckStatus;
  reason: string | null;
}

export interface AngelHolding {
  symbol: string;
  isin: string | null;
  quantity: number;
  name?: string;
}

export interface MatchInput {
  link: CompanyLink;
  /** Checks start here (financial year start). */
  from: string;
  days: TradeDay[];
  ledger: AngelLedgerRow[];
  /** Last date Angel's statements cover; later Tally entries wait for data. */
  angelDataTo: string | null;
  tally: TallyVoucher[];
  holdings: AngelHolding[];
  holdingsAsOf: string | null;
  tallyStock: { name: string; quantity: number }[];
  existingItems: string[];
  corporateActions: CorporateAction[];
  /** Pending (not yet posted) vouchers by key, to explain gaps. */
  pendingKeys: Set<string>;
  /** Angel ledger balance (positive = with Angel) and Tally's broker balance on that date. */
  balance: { date: string; angel: number; tally: number } | null;
}

const TOLERANCE = 2; // rupees of rounding per day

export function matchAll(input: MatchInput): Check[] {
  const { link } = input;
  const checks: Check[] = [];
  const tally = input.tally.filter((t) => t.date >= input.from);
  const isTradeVoucher = (t: TallyVoucher) => t.lines.some((l) => l.ledger === link.investmentLedger);
  const isCharge = (t: TallyVoucher) => t.lines.some((l) => l.ledger === link.chargesLedger);
  const waitingFor = (date: string) => !input.angelDataTo || date > input.angelDataTo;

  // Trade days.
  const ledgerTrades = new Map<string, number>();
  for (const e of input.ledger) if (/TRADES EXECUTED/i.test(e.description)) ledgerTrades.set(e.date, r2((ledgerTrades.get(e.date) ?? 0) + e.credit - e.debit));
  const angelDays = new Map(input.days.filter((d) => d.date >= input.from).map((d) => [d.date, d]));
  const tallyDays = new Map<string, number>();
  const tallyDayVch = new Map<string, string[]>();
  for (const t of tally.filter(isTradeVoucher)) {
    tallyDays.set(t.date, (tallyDays.get(t.date) ?? 0) + brokerEffect(t, link.brokerLedger));
    tallyDayVch.set(t.date, [...(tallyDayVch.get(t.date) ?? []), `${t.type} ${t.number}`]);
  }
  for (const date of [...new Set([...angelDays.keys(), ...tallyDays.keys()])].sort()) {
    const a = angelDays.get(date);
    const t = tallyDays.get(date);
    const key = `${link.clientCode}:${date}:TRADES`;
    let status: CheckStatus;
    let reason: string | null = null;
    if (a && t !== undefined) {
      // Angel's ledger posts the day's bill; its trade report can differ by a rupee or two (OFS stamp duty and the like).
      const billed = ledgerTrades.get(date);
      status = Math.abs(t - a.net) <= TOLERANCE || (billed !== undefined && Math.abs(t - billed) <= TOLERANCE) ? "MATCHED" : "DIFFERENCE";
      if (status === "DIFFERENCE") reason = "The day's total in Tally differs from Angel. Check the stock lines of this journal.";
      else if (a.source === "SMARTAPI") reason = "Matched against live fills with estimated charges; rechecked when the contract note arrives.";
    } else if (a) {
      status = "DIFFERENCE";
      reason = input.pendingKeys.has(key) ? "Not in Tally yet: waiting to be posted (approve it below)." : "Not in Tally.";
    } else if (waitingFor(date) || date === input.angelDataTo) {
      status = "WAITING";
      reason = date === input.angelDataTo ? "Angel's statements were downloaded on this day, before its trades were billed; the next statement will show them." : "Angel's contract note or trade report for this day has not arrived yet.";
    } else {
      status = "DIFFERENCE";
      reason = "In Tally but Angel shows no trades that day.";
    }
    checks.push({
      area: "TRADE_DAY",
      key,
      date,
      label: `Trades ${date}${tallyDayVch.get(date) ? ` (${tallyDayVch.get(date)!.join(", ")})` : ""}`,
      angelValue: a ? a.net : null,
      tallyValue: t ?? null,
      difference: a && t !== undefined ? r2(t - a.net) : null,
      status,
      reason,
    });
  }

  // Charges and fund movements.
  const used = new Set<TallyVoucher>();
  const seen = new Map<string, number>();
  for (const e of input.ledger.filter((l) => l.date >= input.from)) {
    const kind = ledgerKind(e.description);
    if (!kind) continue;
    const amount = r2(e.credit - e.debit); // + = Dr broker in Tally
    const n = (seen.get(`${e.date}:${kind}`) ?? 0) + 1;
    seen.set(`${e.date}:${kind}`, n);
    const key = `${link.clientCode}:${e.date}:${kind}:${n}`;
    const candidates = tally.filter((t) => !used.has(t) && !isTradeVoucher(t) && (kind === "CHARGES" ? isCharge(t) : !isCharge(t)));
    const near = (days: number) =>
      candidates.find((t) => Math.abs(brokerEffect(t, link.brokerLedger) - amount) <= 1 && Math.abs(Date.parse(t.date) - Date.parse(e.date)) <= days * 86_400_000);
    const hit = near(0) ?? near(7);
    if (hit) used.add(hit);
    checks.push({
      area: kind === "CHARGES" ? "CHARGE" : "FUNDS",
      key,
      date: e.date,
      label: `${e.description}${hit ? ` (${hit.type} ${hit.number}${hit.date !== e.date ? `, ${hit.date}` : ""})` : ""}`,
      angelValue: amount,
      tallyValue: hit ? brokerEffect(hit, link.brokerLedger) : null,
      difference: hit ? r2(brokerEffect(hit, link.brokerLedger) - amount) : null,
      status: hit ? "MATCHED" : "DIFFERENCE",
      reason: hit
        ? hit.date !== e.date
          ? "Booked on a different date in Tally."
          : null
        : input.pendingKeys.has(key)
          ? "Not in Tally yet: waiting to be posted."
          : "Not in Tally.",
    });
  }
  for (const t of tally.filter((v) => !isTradeVoucher(v) && !used.has(v))) {
    if (!t.lines.some((l) => l.ledger === link.brokerLedger)) continue;
    const amount = brokerEffect(t, link.brokerLedger);
    checks.push({
      area: isCharge(t) ? "CHARGE" : "FUNDS",
      key: `${link.clientCode}:${t.date}:TALLY:${t.guid || `${t.type}-${t.number}`}`,
      date: t.date,
      label: `${t.type} ${t.number}${t.narration ? ` ${t.narration}` : ""}`,
      angelValue: null,
      tallyValue: amount,
      difference: null,
      status: waitingFor(t.date) ? "WAITING" : "DIFFERENCE",
      reason: waitingFor(t.date) ? "Angel's ledger for this date has not arrived yet." : "In Tally but not in Angel's ledger.",
    });
  }

  // Broker balance on the date of Angel's latest ledger.
  if (input.balance) {
    const { date, angel, tally: t } = input.balance;
    const diff = r2(t - angel);
    checks.push({
      area: "BALANCE",
      key: `${link.clientCode}:BALANCE`,
      date,
      label: `${link.brokerLedger} balance on ${date}`,
      angelValue: angel,
      tallyValue: t,
      difference: diff,
      ...balanceStatus(diff, date, checks),
    });
  }

  // Holdings: Angel's quantity per scrip against the Tally stock item.
  if (input.holdingsAsOf) {
    const tallyQty = new Map(input.tallyStock.map((s) => [s.name, s.quantity]));
    const angelByItem = new Map<string, { qty: number; symbols: string[] }>();
    for (const h of input.holdings) {
      const { item } = resolveItem(link, { symbol: h.symbol, isin: h.isin, scripName: h.name ?? h.symbol }, input.existingItems, true);
      const m = angelByItem.get(item) ?? { qty: 0, symbols: [] };
      m.qty += h.quantity;
      m.symbols.push(h.symbol.replace(/-EQ$|-BE$/, ""));
      angelByItem.set(item, m);
    }
    const items = new Set([...angelByItem.keys(), ...input.tallyStock.filter((s) => Math.abs(s.quantity) > 0.0001).map((s) => s.name)]);
    for (const item of [...items].sort()) {
      const a = angelByItem.get(item)?.qty ?? 0;
      const t = tallyQty.get(item) ?? 0;
      const diff = r2(t - a);
      const symbol = angelByItem.get(item)?.symbols[0] ?? item;
      checks.push({
        area: "HOLDING",
        key: `${link.clientCode}:HOLDING:${item}`,
        date: input.holdingsAsOf,
        label: item,
        angelValue: a,
        tallyValue: t,
        difference: diff,
        status: Math.abs(diff) < 0.0001 ? "MATCHED" : "DIFFERENCE",
        reason: Math.abs(diff) < 0.0001 ? null : explainHolding(symbol, a, t, input),
      });
    }
  }
  return checks;
}

function balanceStatus(diff: number, date: string, checks: Check[]): { status: CheckStatus; reason: string } {
  if (Math.abs(diff) <= 10) return { status: "MATCHED", reason: "Matched (rounding of rupee entries only)." };
  // Entries Tally has up to that date that Angel's statement does not show yet.
  const waiting = checks.filter((c) => c.status === "WAITING" && c.date !== null && c.date <= date && c.area !== "HOLDING");
  const wait = r2(waiting.reduce((s, c) => s + (c.tallyValue ?? 0), 0));
  if (waiting.length && Math.abs(diff - wait) <= 10)
    return { status: "WAITING", reason: `Explained by ${waiting.map((c) => c.label).join(", ")}, not yet in Angel's statement.` };
  return { status: "DIFFERENCE", reason: explainBalance(diff - wait, checks) };
}

function explainBalance(diff: number, checks: Check[]): string {
  const open = checks.filter((c) => (c.area === "TRADE_DAY" || c.area === "CHARGE" || c.area === "FUNDS") && c.status === "DIFFERENCE");
  const gap = r2(open.reduce((s, c) => s + ((c.tallyValue ?? 0) - (c.angelValue ?? 0)), 0));
  if (open.length && Math.abs(gap - diff) <= Math.max(2, open.length)) return `Explained by ${open.length} unmatched entr${open.length === 1 ? "y" : "ies"} listed here.`;
  return "Not explained by the listed entries; check the opening balance and entries before the period.";
}

function explainHolding(symbol: string, angel: number, tally: number, input: MatchInput): string {
  const ca = input.corporateActions.find((c) => c.symbol.replace(/-EQ$|-BE$/, "") === symbol);
  if (ca && tally > 0) {
    const after = ca.kind === "BONUS" ? tally + Math.floor((tally * ca.ratioTo) / ca.ratioFrom) : Math.floor((tally * ca.ratioTo) / ca.ratioFrom);
    if (Math.abs(after - angel) < 0.0001) return `${ca.kind === "BONUS" ? "Bonus" : "Split"} ${ca.ratioFrom}:${ca.ratioTo} (ex ${ca.exDate}) not booked in Tally.`;
  }
  if (tally > 0 && angel > 0) {
    for (const [from, to] of [[1, 1], [2, 1], [1, 2], [1, 5], [1, 10], [1, 4], [3, 1], [1, 3]]) {
      if (Math.abs(tally + Math.floor((tally * to) / from) - angel) < 0.0001) return `Angel has ${angel - tally} more: looks like a ${from}:${to} bonus not booked in Tally.`;
    }
    for (const r of [2, 5, 10, 4]) if (Math.abs(tally * r - angel) < 0.0001) return `Angel has ${r}x Tally's quantity: looks like a 1:${r} split not booked in Tally.`;
  }
  const recent = input.days.filter((d) => input.holdingsAsOf && d.date >= addDays(input.holdingsAsOf, -3));
  for (const d of recent) {
    for (const r of d.rows) {
      if (r.symbol.replace(/-EQ$|-BE$/, "") !== symbol) continue;
      const signed = r.side === "BUY" ? r.quantity : -r.quantity;
      if (Math.abs(angel + signed - tally) < 0.0001) return `The ${d.date} trade has not settled at Angel yet.`;
    }
  }
  if (angel === 0) return "Held in Tally but not in Angel's demat (sold, transferred, or held with another broker).";
  if (tally === 0) return "Held at Angel but not in Tally (purchase, bonus or transfer-in not booked).";
  return "Quantities differ: check trades, bonus or split entries for this scrip.";
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
