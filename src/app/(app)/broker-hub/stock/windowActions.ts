"use server";

import { Prisma } from "@prisma/client";

import type { TlObject } from "@/lib/research/trendlyneText";
import { baseSymbol } from "@/lib/portfolio/stockView";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { toInstrumentOption } from "@/server/data/market";
import { cashInstrument, getStockOrders, getStockView, type StockOrderRow, type StockView } from "@/server/data/stockView";
import { getTradingData, type InstrumentOption, type TradeAccount } from "@/server/data/trading";
import { listToolAccounts, type ToolAccount } from "@/server/data/tradingTools";
import { num } from "@/server/data/mappers";

export interface StockRef {
  symbol: string;
  exchange?: string;
  token?: string;
  name?: string;
}

export interface GttLine {
  id: string;
  account: string;
  side: "BUY" | "SELL";
  leg: string;
  trigger: number;
  quantity: number;
  status: string;
}

export interface StockWindowData {
  base: string;
  instrument: InstrumentOption | null;
  family: StockView | null;
  orders: StockOrderRow[];
  gtts: GttLine[];
  accounts: TradeAccount[];
  gttAccounts: ToolAccount[];
  liveTrading: boolean;
  layout: ChartLayoutData | null;
}

export interface ChartLayoutData {
  indicators: string[];
  drawings: unknown[];
}

/** Everything the stock window needs besides prices: who holds it, orders, GTTs, accounts, the saved chart. */
export async function openStockWindow(ref: StockRef): Promise<StockWindowData | null> {
  const session = await getSession();
  if (!session) return null;
  const db = getDb();
  const base = baseSymbol(ref.symbol);
  let instrument: InstrumentOption | null = null;
  if (ref.exchange && ref.token) {
    const row = await db.brokerInstrument.findFirst({ where: { exchange: ref.exchange, token: ref.token } });
    instrument = row ? toInstrumentOption(row) : null;
  }
  // Derivatives and indices have no family-holding view; cash shares do.
  const isCash = !instrument || instrument.exchange === "NSE" || instrument.exchange === "BSE";
  instrument ??= await cashInstrument(base);
  const [family, orders, trading, gttAccounts, gtts, layout] = await Promise.all([
    isCash ? getStockView(base) : Promise.resolve(null),
    getStockOrders(base),
    getTradingData(),
    listToolAccounts(),
    db.gttRule.findMany({
      where: { tenantId: session.tenant.id, symbol: { in: [base, `${base}-EQ`, `${base}-BE`] }, status: { in: ["PENDING_APPROVAL", "QUEUED", "ACTIVE"] } },
      include: { brokerAccount: { select: { clientCode: true, ownerName: true, member: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
    }),
    instrument
      ? db.chartLayout.findFirst({
          where: { userId: session.user.id, OR: [{ exchange: instrument.exchange, token: instrument.token }, { exchange: "*", token: "*" }] },
          orderBy: { token: "desc" },
        })
      : Promise.resolve(null),
  ]);
  if (isCash) await requestResearch(base);
  return {
    base,
    instrument,
    family,
    orders,
    gtts: gtts.map((g) => ({
      id: g.id,
      account: `${g.brokerAccount.member?.name ?? g.brokerAccount.ownerName} · ${g.brokerAccount.clientCode}`,
      side: g.side,
      leg: g.leg,
      trigger: num(g.triggerPrice),
      quantity: num(g.quantity),
      status: g.status,
    })),
    accounts: trading.accounts,
    gttAccounts,
    liveTrading: trading.liveTrading,
    layout: layout ? (layout.data as unknown as ChartLayoutData) : null,
  };
}

/** Save this user's indicators and drawings for one chart, and the indicators as their default. */
export async function saveChartLayout(exchange: string, token: string, data: ChartLayoutData): Promise<void> {
  const session = await getSession();
  if (!session) return;
  const db = getDb();
  const clean: ChartLayoutData = { indicators: data.indicators.slice(0, 12).map(String), drawings: data.drawings.slice(0, 60) };
  const json = clean as unknown as Prisma.InputJsonValue;
  const where = { tenantId: session.tenant.id, userId: session.user.id };
  await db.chartLayout.upsert({
    where: { userId_exchange_token: { userId: session.user.id, exchange, token } },
    update: { data: json },
    create: { ...where, exchange, token, data: json },
  });
  await db.chartLayout.upsert({
    where: { userId_exchange_token: { userId: session.user.id, exchange: "*", token: "*" } },
    update: { data: { indicators: clean.indicators, drawings: [] } },
    create: { ...where, exchange: "*", token: "*", data: { indicators: clean.indicators, drawings: [] } },
  });
}

const KINDS = ["overview", "technical", "news", "events"] as const;

async function requestResearch(base: string): Promise<void> {
  const now = new Date();
  const db = getDb();
  await Promise.all(
    KINDS.map((kind) =>
      db.stockResearch.upsert({ where: { symbol_kind: { symbol: base, kind } }, update: { requestedAt: now }, create: { symbol: base, kind, requestedAt: now } }),
    ),
  );
}

export interface ResearchData {
  overview: TlObject | null;
  technical: TlObject | null;
  news: TlObject | null;
  events: TlObject | null;
  fetchedAt: string | null;
  error: string | null;
  /** True while the office PC has not answered yet. */
  waiting: boolean;
}

/** Trendlyne research the office PC has fetched for this stock (and keep it fresh while the window is open). */
export async function loadResearch(symbol: string): Promise<ResearchData | null> {
  const session = await getSession();
  if (!session) return null;
  const base = baseSymbol(symbol);
  await requestResearch(base);
  const rows = await getDb().stockResearch.findMany({ where: { symbol: base } });
  const by = new Map(rows.map((r) => [r.kind, r]));
  const pick = (k: string) => (by.get(k)?.data as TlObject | null | undefined) ?? null;
  const newest = rows.reduce<Date | null>((m, r) => (r.fetchedAt && (!m || r.fetchedAt > m) ? r.fetchedAt : m), null);
  const errors = rows.filter((r) => r.error && !r.data).map((r) => r.error);
  return {
    overview: pick("overview"),
    technical: pick("technical"),
    news: pick("news"),
    events: pick("events"),
    fetchedAt: newest ? newest.toISOString() : null,
    error: errors[0] ?? null,
    waiting: rows.every((r) => !r.fetchedAt),
  };
}
