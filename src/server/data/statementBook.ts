import "server-only";

import { cache } from "react";

import { getDb } from "../db";
import { day, num } from "./mappers";

/**
 * Reporting from Angel's own statements for accounts without a live API
 * login (Kunal, 15 Dec 2026: the API is for trading; reporting may come from
 * statements). The latest tax P&L statement of each account gives its open
 * holdings (quantity, cost and Angel's closing rate) and the ledger closing
 * balance on the statement date. Live data wins only when the account synced
 * with Angel on or after that date.
 */

export interface StatementHolding {
  isin: string | null;
  symbol: string;
  quantity: number;
  avgBuyPrice: number;
  buyValue: number;
  closingRate: number;
  value: number;
  stUnrealised: number;
  ltUnrealised: number;
  stQty: number;
  ltQty: number;
}

export interface StatementAccount {
  brokerAccountId: string;
  clientCode: string;
  /** Angel's statement date (YYYY-MM-DD). */
  asOf: string;
  financialYear: string;
  /** Holdings at Angel's closing rate on the statement date. */
  equity: number;
  invested: number;
  /** Ledger closing balance on the statement date (credit = money with Angel). */
  cash: number;
  holdings: StatementHolding[];
  /** True when no live sync on or after the statement date: report from the statement. */
  inUse: boolean;
}

/** India date of a timestamp. */
const indiaDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

/** Statement figures per broker account (only accounts with a tax P&L statement). */
export const getStatementBook = cache(async (tenantId: string): Promise<Map<string, StatementAccount>> => {
  const db = getDb();
  const [accounts, statements] = await Promise.all([
    db.brokerAccount.findMany({ where: { tenantId }, select: { id: true, clientCode: true, lastSyncedAt: true } }),
    db.brokerPnlStatement.findMany({
      where: { tenantId },
      orderBy: { periodTo: "desc" },
      include: { openHoldings: true },
    }),
  ]);
  const out = new Map<string, StatementAccount>();
  for (const a of accounts) {
    const s = statements.find((x) => x.brokerAccountId === a.id);
    if (!s) continue;
    const asOf = day(s.periodTo);
    const summary = (s.summary ?? {}) as Record<string, unknown>;
    const holdings: StatementHolding[] = s.openHoldings
      .map((h) => {
        const quantity = num(h.quantity);
        const closingRate = num(h.closingRate);
        return {
          isin: h.isin,
          symbol: h.symbol,
          quantity,
          avgBuyPrice: num(h.avgBuyPrice),
          buyValue: num(h.buyValue),
          closingRate,
          value: Math.round(quantity * closingRate * 100) / 100,
          stUnrealised: num(h.stUnrealised),
          ltUnrealised: num(h.ltUnrealised),
          stQty: num(h.stQty),
          ltQty: num(h.ltQty),
        };
      })
      .filter((h) => h.quantity > 0)
      .sort((x, y) => y.value - x.value);
    const live = a.lastSyncedAt ? indiaDay(a.lastSyncedAt) >= asOf : false;
    out.set(a.id, {
      brokerAccountId: a.id,
      clientCode: a.clientCode,
      asOf,
      financialYear: s.financialYear,
      equity: holdings.reduce((t, h) => t + h.value, 0),
      invested: holdings.reduce((t, h) => t + h.buyValue, 0),
      cash: Number(summary["Ledger Closing Balance"]) || 0,
      holdings,
      inUse: !live,
    });
  }
  return out;
});

/** "15 Dec 2026" */
export function statementDateLabel(isoDay: string): string {
  if (!isoDay) return "";
  return new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
