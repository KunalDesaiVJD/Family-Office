"use server";

import { INDEX_INSTRUMENTS } from "@/lib/market/marketData";
import { getSession } from "@/server/auth/session";
import { getChart, getMarketData, getQuote, type ChartData, type MarketData, type QuoteView } from "@/server/data/market";
import { getTradingData, type TradingData } from "@/server/data/trading";
import { getDb } from "@/server/db";

export interface TerminalSnapshot extends MarketData {
  trading: TradingData;
  at: string;
}

/** Everything the Trade screen refreshes every couple of seconds. */
export async function loadTerminal(): Promise<TerminalSnapshot | null> {
  const session = await getSession();
  if (!session) return null;
  const [market, trading] = await Promise.all([getMarketData(session.tenant.id, session.user.id), getTradingData()]);
  return { ...market, trading, at: new Date().toISOString() };
}

export interface ChartSnapshot extends Omit<ChartData, "candles"> {
  /** Null when the candles have not changed since knownFetchedAt. */
  candles: ChartData["candles"] | null;
  quote: QuoteView;
}

/** Candles and the live quote for the chart. Opening a chart asks the office PC to start quoting the symbol. */
export async function loadChart(
  exchange: string,
  token: string,
  interval: string,
  symbol: string,
  name: string,
  knownFetchedAt: string | null = null,
): Promise<ChartSnapshot | null> {
  const session = await getSession();
  if (!session) return null;
  const known = await getDb().brokerInstrument.findFirst({ where: { exchange, token }, select: { id: true } });
  const isIndex = INDEX_INSTRUMENTS.some((i) => i.exchange === exchange && i.token === token);
  const quote = await getQuote(exchange, token, symbol, name);
  if (!known && !isIndex) return { candles: [], fetchedAt: null, error: "Unknown symbol.", quote };
  const chart = await getChart(exchange, token, interval);
  return { ...chart, candles: knownFetchedAt && chart.fetchedAt === knownFetchedAt ? null : chart.candles, quote };
}

export async function addToWatchlist(exchange: string, token: string): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sign in again." };
  const db = getDb();
  const inst = await db.brokerInstrument.findFirst({ where: { exchange, token } });
  if (!inst) return { error: "Choose a symbol from the list." };
  const count = await db.watchlistItem.count({ where: { userId: session.user.id } });
  if (count >= 100) return { error: "A watchlist holds up to 100 symbols." };
  await db.watchlistItem.upsert({
    where: { userId_exchange_token: { userId: session.user.id, exchange, token } },
    update: {},
    create: { tenantId: session.tenant.id, userId: session.user.id, exchange, token, symbol: inst.symbol, name: inst.name, sortOrder: count },
  });
  return {};
}

export async function removeFromWatchlist(id: string): Promise<void> {
  const session = await getSession();
  if (!session) return;
  await getDb().watchlistItem.deleteMany({ where: { id, userId: session.user.id } });
}

/** Add every held symbol (NSE where listed) to the user's watchlist. */
export async function addHoldingsToWatchlist(): Promise<void> {
  const session = await getSession();
  if (!session) return;
  const market = await getMarketData(session.tenant.id, session.user.id);
  const db = getDb();
  let order = market.watchlist.length;
  for (const h of market.holdings) {
    if (!h.instrument) continue;
    await db.watchlistItem.upsert({
      where: { userId_exchange_token: { userId: session.user.id, exchange: h.instrument.exchange, token: h.instrument.token } },
      update: {},
      create: {
        tenantId: session.tenant.id,
        userId: session.user.id,
        exchange: h.instrument.exchange,
        token: h.instrument.token,
        symbol: h.instrument.symbol,
        name: h.instrument.name,
        sortOrder: order++,
      },
    });
  }
}
