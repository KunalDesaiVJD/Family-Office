import "server-only";

import type { DbOrderStatus, DbTradingSegment } from "@/lib/trading/angelRules";
import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { iso, num } from "./mappers";
import type { TradeOrderRow } from "./trading";

export type OrderTab = "open" | "executed" | "closed" | "all";

export const OPEN_STATUSES: DbOrderStatus[] = ["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"];
const TAB_STATUSES: Record<Exclude<OrderTab, "all">, DbOrderStatus[]> = {
  open: OPEN_STATUSES,
  executed: ["EXECUTED"],
  closed: ["REJECTED", "CANCELLED", "DRAFT"],
};

export interface OrderEventRow {
  at: string;
  from: string | null;
  to: string;
  source: string;
  note: string;
}

export interface OrderBookRow extends TradeOrderRow {
  events: OrderEventRow[];
}

export interface OrderBook {
  rows: OrderBookRow[];
  counts: Record<OrderTab, number>;
  accounts: { id: string; label: string }[];
}

const DAYS = 30;

function eventNote(detail: unknown): string {
  if (!detail || typeof detail !== "object") return "";
  const d = detail as Record<string, unknown>;
  for (const k of ["reason", "message", "text", "statusText", "note"]) if (typeof d[k] === "string" && d[k]) return String(d[k]);
  return "";
}

/** Every family account's orders from the last 30 days, plus any still open, with their event trail. */
export async function getOrderBook(tab: OrderTab, accountId?: string): Promise<OrderBook> {
  const tenantId = await getCurrentTenantId();
  const empty = { rows: [], counts: { open: 0, executed: 0, closed: 0, all: 0 }, accounts: [] };
  if (!tenantId) return empty;
  const db = getDb();
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const scope = { tenantId, OR: [{ createdAt: { gte: since } }, { status: { in: OPEN_STATUSES } }] };
  const [accounts, users, grouped] = await Promise.all([
    db.brokerAccount.findMany({ where: { tenantId }, orderBy: { ownerName: "asc" }, select: { id: true, ownerName: true, clientCode: true, member: { select: { name: true } } } }),
    db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    db.order.groupBy({ by: ["status"], where: { ...scope, ...(accountId ? { brokerAccountId: accountId } : {}) }, _count: { _all: true } }),
  ]);
  const label = new Map(accounts.map((a) => [a.id, `${a.member?.name ?? a.ownerName} · ${a.clientCode}`]));
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const count = (st: DbOrderStatus[]) => grouped.filter((g) => st.includes(g.status as DbOrderStatus)).reduce((t, g) => t + g._count._all, 0);

  const orders = await db.order.findMany({
    where: {
      ...scope,
      ...(accountId ? { brokerAccountId: accountId } : {}),
      ...(tab === "all" ? {} : { status: { in: TAB_STATUSES[tab] } }),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { events: { orderBy: { occurredAt: "asc" } } },
  });

  return {
    accounts: accounts.map((a) => ({ id: a.id, label: label.get(a.id)! })),
    counts: {
      open: count(TAB_STATUSES.open),
      executed: count(TAB_STATUSES.executed),
      closed: count(TAB_STATUSES.closed),
      all: grouped.reduce((t, g) => t + g._count._all, 0),
    },
    rows: orders.map((o) => ({
      id: o.id,
      account: label.get(o.brokerAccountId) ?? o.brokerAccountId,
      brokerAccountId: o.brokerAccountId,
      symbol: o.symbol,
      exchange: o.exchange ?? "",
      side: o.side,
      productType: o.productType ?? "",
      quantity: num(o.quantity),
      filledQuantity: num(o.filledQuantity),
      limitPrice: num(o.limitPrice),
      averagePrice: o.averagePrice ? num(o.averagePrice) : null,
      value: num(o.quantity) * num(o.limitPrice),
      status: o.status as DbOrderStatus,
      segment: (o.segment as DbTradingSegment | null) ?? null,
      reason: o.statusReason ?? o.brokerStatusText ?? "",
      brokerOrderId: o.brokerOrderId ?? "",
      createdById: o.createdById ?? "",
      createdByName: o.createdById ? userName.get(o.createdById) ?? "" : "",
      checkersRequired: o.checkersRequired,
      approverIds: o.approverIds,
      cancelRequested: Boolean(o.cancelRequestedAt),
      createdAt: iso(o.createdAt),
      events: o.events.map((e) => ({ at: iso(e.occurredAt), from: e.fromStatus, to: e.toStatus, source: e.source, note: eventNote(e.detail) })),
    })),
  };
}
