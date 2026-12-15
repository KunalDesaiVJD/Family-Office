import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, num } from "./mappers";
import { segmentForExchange, type DbOrderStatus, type DbTradingSegment } from "@/lib/trading/angelRules";

export interface TradeAccount {
  id: string;
  label: string;
  clientCode: string;
  availableCash: number;
  netMargin: number;
  connected: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
}

export interface TradeOrderRow {
  id: string;
  account: string;
  brokerAccountId: string;
  symbol: string;
  exchange: string;
  side: "BUY" | "SELL";
  productType: string;
  quantity: number;
  filledQuantity: number;
  limitPrice: number;
  averagePrice: number | null;
  value: number;
  status: DbOrderStatus;
  segment: DbTradingSegment | null;
  reason: string;
  brokerOrderId: string;
  createdById: string;
  createdByName: string;
  checkersRequired: number;
  approverIds: string[];
  cancelRequested: boolean;
  createdAt: string;
}

export interface InstrumentOption {
  exchange: string;
  token: string;
  symbol: string;
  name: string;
  instrumentType: string;
  expiry: string | null;
  lotSize: number;
  tickSize: number;
  segment: DbTradingSegment;
}

export interface TradingData {
  accounts: TradeAccount[];
  orders: TradeOrderRow[];
  liveTrading: boolean;
  instrumentsLoaded: boolean;
}

const EMPTY: TradingData = { accounts: [], orders: [], liveTrading: false, instrumentsLoaded: false };

/** Angel accounts the office PC can trade (keys in its vault), today's orders and the live-trading switch. */
export function getTradingData(): Promise<TradingData> {
  return withTenant(EMPTY, async (tenantId) => {
    const db = getDb();
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [accounts, orders, flag, users, instrument] = await Promise.all([
      db.brokerAccount.findMany({
        where: { tenantId, credentialRef: { startsWith: "vault:angel/" } },
        orderBy: { ownerName: "asc" },
        include: { member: { select: { name: true } } },
      }),
      db.order.findMany({
        where: {
          tenantId,
          OR: [
            { createdAt: { gte: since } },
            { status: { in: ["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"] } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      db.featureFlag.findUnique({ where: { tenantId_key: { tenantId, key: "controlledTrading" } } }),
      db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
      db.brokerInstrument.findFirst({ select: { id: true } }),
    ]);
    const label = new Map(accounts.map((a) => [a.id, `${a.member?.name ?? a.ownerName} · ${a.clientCode}`]));
    const userName = new Map(users.map((u) => [u.id, u.name]));
    return {
      liveTrading: Boolean(flag?.enabled),
      instrumentsLoaded: Boolean(instrument),
      accounts: accounts.map((a) => ({
        id: a.id,
        label: label.get(a.id)!,
        clientCode: a.clientCode,
        availableCash: num(a.cashBalance),
        netMargin: num(a.netMargin),
        connected: a.connectionStatus === "CONNECTED" || a.connectionStatus === "SYNCING",
        lastSyncedAt: a.lastSyncedAt ? iso(a.lastSyncedAt) : null,
        syncError: a.syncError,
      })),
      orders: orders.map((o) => ({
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
      })),
    };
  });
}

/** Symbol search for the order ticket (Angel's instrument list). */
export async function searchInstruments(query: string): Promise<InstrumentOption[]> {
  const q = query.trim().toUpperCase();
  if (q.length < 2) return [];
  const rows = await getDb().brokerInstrument.findMany({
    where: {
      OR: [{ symbol: { startsWith: q } }, { name: { startsWith: q } }],
    },
    orderBy: [{ symbol: "asc" }],
    take: 25,
  });
  return rows.map(toOption).filter((r): r is InstrumentOption => r !== null);
}

type InstrumentRow = NonNullable<Awaited<ReturnType<ReturnType<typeof getDb>["brokerInstrument"]["findFirst"]>>>;

function toOption(r: InstrumentRow): InstrumentOption | null {
  const segment = segmentForExchange(r.exchange);
  return segment
    ? {
        exchange: r.exchange,
        token: r.token,
        symbol: r.symbol,
        name: r.name,
        instrumentType: r.instrumentType,
        expiry: r.expiry,
        lotSize: r.lotSize,
        tickSize: num(r.tickSize),
        segment,
      }
    : null;
}

/** One instrument by exchange and token (a link that opens a symbol on the Trade screen). */
export async function findInstrument(exchange: string, token: string): Promise<InstrumentOption | null> {
  const row = await getDb().brokerInstrument.findFirst({ where: { exchange, token } });
  return row ? toOption(row) : null;
}
