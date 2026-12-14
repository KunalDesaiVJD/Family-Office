import "server-only";

import { buildStatement, financialYear, type LedgerEntryType, type LedgerRowInput, type Statement } from "@/lib/ledger/statement";
import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { day, num } from "./mappers";

export interface LedgerAccount {
  id: string;
  name: string;
  clientCode: string;
  books: string[];
  /** Latest balance per book, Angel's sign (positive = Cr). */
  closing: Record<string, number>;
  lastEntry: string | null;
}

export interface StatementQuery {
  accountId?: string;
  book?: string;
  from?: string;
  to?: string;
  type?: LedgerEntryType | "";
  query?: string;
}

export interface StatementPage {
  accounts: LedgerAccount[];
  account: LedgerAccount | null;
  book: string;
  statement: Statement | null;
  firstEntry: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Every Angel account with a ledger, its books and closing balances. */
export async function listLedgerAccounts(tenantId: string): Promise<LedgerAccount[]> {
  const db = getDb();
  const [accounts, latest] = await Promise.all([
    db.brokerAccount.findMany({ where: { tenantId }, select: { id: true, ownerName: true, clientCode: true, member: { select: { name: true } } }, orderBy: { ownerName: "asc" } }),
    db.brokerLedgerEntry.groupBy({ by: ["brokerAccountId", "book"], where: { tenantId }, _max: { entryDate: true } }),
  ]);
  // The last row of each account and book carries its closing balance.
  const lastRows = latest.length
    ? await db.brokerLedgerEntry.findMany({
        where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, book: l.book, entryDate: l._max.entryDate ?? undefined })) },
        orderBy: [{ entryDate: "asc" }, { sequence: "asc" }],
        select: { brokerAccountId: true, book: true, entryDate: true, balance: true },
      })
    : [];
  return accounts.map((a) => {
    const mine = lastRows.filter((r) => r.brokerAccountId === a.id);
    const closing: Record<string, number> = {};
    for (const r of mine) closing[r.book] = num(r.balance);
    const books = Object.keys(closing).sort((x, y) => (x === "Combined" ? -1 : y === "Combined" ? 1 : x.localeCompare(y)));
    const lastEntry = mine.reduce<string | null>((m, r) => (m && m > day(r.entryDate) ? m : day(r.entryDate)), null);
    return { id: a.id, name: a.member?.name ?? a.ownerName, clientCode: a.clientCode, books, closing, lastEntry };
  });
}

/** Statement for one account and book over a period (default: current financial year). */
export async function getStatementPage(q: StatementQuery): Promise<StatementPage> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return { accounts: [], account: null, book: "Combined", statement: null, firstEntry: null };
  const accounts = await listLedgerAccounts(tenantId);
  const withLedger = accounts.filter((a) => a.books.length > 0);
  const account = withLedger.find((a) => a.id === q.accountId) ?? withLedger[0] ?? null;
  if (!account) return { accounts, account: null, book: "Combined", statement: null, firstEntry: null };
  const book = q.book && account.books.includes(q.book) ? q.book : account.books[0];

  const fy = financialYear(account.lastEntry ?? new Date().toISOString().slice(0, 10));
  const from = q.from && ISO.test(q.from) ? q.from : fy.from;
  const to = q.to && ISO.test(q.to) && q.to >= from ? q.to : fy.to;

  const rows = await getDb().brokerLedgerEntry.findMany({
    where: { tenantId, brokerAccountId: account.id, book, entryDate: { lte: new Date(`${to}T00:00:00Z`) } },
    orderBy: [{ entryDate: "asc" }, { sequence: "asc" }],
  });
  const input: LedgerRowInput[] = rows.map((r) => ({
    id: r.id,
    date: day(r.entryDate),
    sequence: r.sequence,
    exchange: r.exchange,
    description: r.description,
    debit: num(r.debit),
    credit: num(r.credit),
    balance: num(r.balance),
    isOpening: r.isOpening,
  }));
  return {
    accounts,
    account,
    book,
    statement: buildStatement(input, { from, to }, { type: q.type, query: q.query }),
    firstEntry: input[0]?.date ?? null,
  };
}
