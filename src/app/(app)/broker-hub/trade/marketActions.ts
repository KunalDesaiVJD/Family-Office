"use server";

import { INDEX_INSTRUMENTS } from "@/lib/market/marketData";
import { getSession } from "@/server/auth/session";
import { getChart, getMarketData, getQuote, getWatchlistData, type ChartData, type MarketData, type QuoteView, type WatchlistData } from "@/server/data/market";
import { getTradingData, type TradingData } from "@/server/data/trading";
import { getDb } from "@/server/db";

export interface TerminalSnapshot extends MarketData {
  trading: TradingData;
  at: string;
}

/** Everything the Trade screen refreshes every couple of seconds. */
export async function loadTerminal(watchlistId?: string | null): Promise<TerminalSnapshot | null> {
  const session = await getSession();
  if (!session) return null;
  const [market, trading] = await Promise.all([getMarketData(session.tenant.id, session.user.id, watchlistId), getTradingData()]);
  return { ...market, trading, at: new Date().toISOString() };
}

/** The side panel's watchlist: tabs plus the live rows of one list. */
export async function loadWatchRail(watchlistId?: string | null): Promise<WatchlistData | null> {
  const session = await getSession();
  if (!session) return null;
  return getWatchlistData(session.tenant.id, session.user.id, watchlistId);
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

const MAX_LISTS = 10;
const MAX_ITEMS = 50;

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** The user's own list by id, or (when none is given or it is gone) their first one, created if they have none. */
async function ownList(session: Session, watchlistId: string | null | undefined) {
  const db = getDb();
  const where = { tenantId: session.tenant.id, userId: session.user.id };
  if (watchlistId) {
    const list = await db.watchlist.findFirst({ where: { ...where, id: watchlistId } });
    if (list) return list;
  }
  return (
    (await db.watchlist.findFirst({ where, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })) ??
    (await db.watchlist.create({ data: { ...where, name: "Watchlist 1" } }))
  );
}

function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 24);
}

export async function createWatchlist(name: string): Promise<{ id?: string; error?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sign in again." };
  const db = getDb();
  const where = { tenantId: session.tenant.id, userId: session.user.id };
  const count = await db.watchlist.count({ where });
  if (count >= MAX_LISTS) return { error: `You can keep up to ${MAX_LISTS} watchlists.` };
  const list = await db.watchlist.create({ data: { ...where, name: cleanName(name) || `Watchlist ${count + 1}`, sortOrder: count } });
  return { id: list.id };
}

export async function renameWatchlist(id: string, name: string): Promise<{ error?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sign in again." };
  const clean = cleanName(name);
  if (!clean) return { error: "Give the watchlist a name." };
  await getDb().watchlist.updateMany({ where: { id, tenantId: session.tenant.id, userId: session.user.id }, data: { name: clean } });
  return {};
}

/** Deletes the list and its symbols (never anything else: orders and holdings are untouched). */
export async function deleteWatchlist(id: string): Promise<void> {
  const session = await getSession();
  if (!session) return;
  await getDb().watchlist.deleteMany({ where: { id, tenantId: session.tenant.id, userId: session.user.id } });
}

export async function addToWatchlist(watchlistId: string | null, exchange: string, token: string): Promise<{ error?: string; watchlistId?: string }> {
  const session = await getSession();
  if (!session) return { error: "Sign in again." };
  const db = getDb();
  const inst = await db.brokerInstrument.findFirst({ where: { exchange, token } });
  if (!inst) return { error: "Choose a symbol from the list." };
  const list = await ownList(session, watchlistId);
  const count = await db.watchlistItem.count({ where: { watchlistId: list.id } });
  if (count >= MAX_ITEMS) return { error: `A watchlist holds up to ${MAX_ITEMS} symbols. Start another one.`, watchlistId: list.id };
  await db.watchlistItem.upsert({
    where: { watchlistId_exchange_token: { watchlistId: list.id, exchange, token } },
    update: {},
    create: { tenantId: session.tenant.id, userId: session.user.id, watchlistId: list.id, exchange, token, symbol: inst.symbol, name: inst.name, sortOrder: count },
  });
  return { watchlistId: list.id };
}

export async function removeFromWatchlist(id: string): Promise<void> {
  const session = await getSession();
  if (!session) return;
  await getDb().watchlistItem.deleteMany({ where: { id, userId: session.user.id } });
}

/** Add every held symbol (NSE where listed) to one of the user's watchlists. */
export async function addHoldingsToWatchlist(watchlistId: string | null): Promise<{ watchlistId?: string }> {
  const session = await getSession();
  if (!session) return {};
  const list = await ownList(session, watchlistId);
  const market = await getMarketData(session.tenant.id, session.user.id, list.id);
  const db = getDb();
  let order = market.watchlist.length;
  for (const h of market.holdings) {
    if (!h.instrument || order >= MAX_ITEMS) continue;
    const { exchange, token, symbol, name } = h.instrument;
    const existing = await db.watchlistItem.findUnique({ where: { watchlistId_exchange_token: { watchlistId: list.id, exchange, token } } });
    if (existing) continue;
    await db.watchlistItem.create({
      data: { tenantId: session.tenant.id, userId: session.user.id, watchlistId: list.id, exchange, token, symbol, name, sortOrder: order++ },
    });
  }
  return { watchlistId: list.id };
}
