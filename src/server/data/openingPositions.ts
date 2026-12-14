import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, lower, num } from "./mappers";

export type OpeningStatus = "draft" | "approved" | "locked";

export interface OpeningPositionRow {
  id: string;
  brokerAccountId: string;
  account: string;
  symbol: string;
  isin: string | null;
  quantity: number;
  costPerUnit: number;
  cost: number;
  acquiredOn: string;
  asOfDate: string;
  status: OpeningStatus;
  /** The acquisition date still equals the as-of date: it was never filled in. */
  dateToConfirm: boolean;
  enteredBy: string;
  approvedBy: string | null;
}

export interface OpeningAccount {
  id: string;
  label: string;
  /** Holdings from the last Angel sync, offered as a starting point. */
  syncedHoldings: number;
}

export interface OpeningData {
  accounts: OpeningAccount[];
  rows: OpeningPositionRow[];
}

export function getOpeningData(): Promise<OpeningData> {
  return withTenant({ accounts: [], rows: [] }, async (tenantId) => {
    const db = getDb();
    const [accounts, rows, users, holdings] = await Promise.all([
      db.brokerAccount.findMany({ where: { tenantId }, orderBy: { ownerName: "asc" } }),
      db.openingPosition.findMany({ where: { tenantId }, orderBy: [{ brokerAccountId: "asc" }, { symbol: "asc" }, { acquiredOn: "asc" }] }),
      db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
      db.holdingSnapshot.groupBy({ by: ["brokerAccountId"], where: { tenantId }, _count: { _all: true } }),
    ]);
    const label = new Map(accounts.map((a) => [a.id, `${a.ownerName} · ${a.clientCode}`]));
    const userName = new Map(users.map((u) => [u.id, u.name]));
    const held = new Map(holdings.map((h) => [h.brokerAccountId, h._count._all]));
    return {
      accounts: accounts.map((a) => ({ id: a.id, label: label.get(a.id)!, syncedHoldings: held.get(a.id) ?? 0 })),
      rows: rows.map((r) => ({
        id: r.id,
        brokerAccountId: r.brokerAccountId,
        account: label.get(r.brokerAccountId) ?? r.brokerAccountId,
        symbol: r.symbol,
        isin: r.isin,
        quantity: num(r.quantity),
        costPerUnit: num(r.costPerUnit),
        cost: num(r.quantity) * num(r.costPerUnit),
        acquiredOn: day(r.acquiredOn),
        asOfDate: day(r.asOfDate),
        status: lower<OpeningStatus>(r.status),
        dateToConfirm: day(r.acquiredOn) === day(r.asOfDate),
        enteredBy: r.enteredById ? (userName.get(r.enteredById) ?? "") : "",
        approvedBy: r.approvedById ? (userName.get(r.approvedById) ?? null) : null,
      })),
    };
  });
}
