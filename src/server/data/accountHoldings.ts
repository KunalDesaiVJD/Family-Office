import "server-only";

import { cache } from "react";

import { getDb } from "../db";
import { num } from "./mappers";
import { getStatementBook } from "./statementBook";

/**
 * Each Angel account's latest holdings, from one source per account: the
 * live SmartAPI snapshot when the account synced on or after Angel's latest
 * statement, otherwise the statement's open holdings at Angel's closing rate.
 * Every reporting screen reads holdings through here.
 */
export interface AccountHoldingRow {
  brokerAccountId: string;
  clientCode: string;
  accountOwner: string;
  isin: string | null;
  symbol: string;
  name: string;
  sector: string;
  quantity: number;
  avgPrice: number;
  ltp: number;
  value: number;
  dayChangePct: number;
  source: "live" | "statement";
  /** YYYY-MM-DD of the snapshot or statement. */
  asOf: string;
}

const indiaDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export const latestAccountHoldings = cache(async (tenantId: string): Promise<AccountHoldingRow[]> => {
  const db = getDb();
  const [book, accounts, latest] = await Promise.all([
    getStatementBook(tenantId).catch(() => new Map<string, never>()),
    db.brokerAccount.findMany({ where: { tenantId }, select: { id: true, clientCode: true, ownerName: true } }),
    db.holdingSnapshot.groupBy({ by: ["brokerAccountId"], where: { tenantId }, _max: { asOf: true } }),
  ]);
  const account = new Map(accounts.map((a) => [a.id, a]));
  const fromStatement = new Set([...book.values()].filter((s) => s.inUse).map((s) => s.brokerAccountId));
  const live = latest.filter((l) => !fromStatement.has(l.brokerAccountId) && l._max.asOf);
  const snapshots = live.length
    ? await db.holdingSnapshot.findMany({
        where: { tenantId, OR: live.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf! })) },
        include: { instrument: { select: { symbol: true, name: true, isin: true, sector: true } } },
      })
    : [];
  const rows: AccountHoldingRow[] = snapshots.map((r) => ({
    brokerAccountId: r.brokerAccountId,
    clientCode: account.get(r.brokerAccountId)?.clientCode ?? "",
    accountOwner: account.get(r.brokerAccountId)?.ownerName ?? "",
    isin: r.instrument.isin,
    symbol: r.instrument.symbol,
    name: r.instrument.name,
    sector: r.instrument.sector ?? "",
    quantity: num(r.quantity),
    avgPrice: num(r.avgPrice),
    ltp: num(r.ltp),
    value: num(r.value),
    dayChangePct: r.dayChangePct,
    source: "live",
    asOf: indiaDay(r.asOf),
  }));
  for (const s of book.values()) {
    if (!s.inUse) continue;
    const a = account.get(s.brokerAccountId);
    for (const h of s.holdings) {
      rows.push({
        brokerAccountId: s.brokerAccountId,
        clientCode: a?.clientCode ?? s.clientCode,
        accountOwner: a?.ownerName ?? "",
        isin: h.isin,
        symbol: h.symbol,
        name: h.symbol,
        sector: "",
        quantity: h.quantity,
        avgPrice: h.quantity ? h.buyValue / h.quantity : h.avgBuyPrice,
        ltp: h.closingRate,
        value: h.value,
        dayChangePct: 0,
        source: "statement",
        asOf: s.asOf,
      });
    }
  }
  return rows.sort((x, y) => y.value - x.value);
});
