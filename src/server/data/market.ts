import "server-only";

import type { BrokerInstrument, LiveQuote } from "@prisma/client";

import { INDEX_INSTRUMENTS, intervalFor, normalizeDepth, quoteKey, type Candle, type MarketDepth } from "@/lib/market/marketData";
import { segmentForExchange } from "@/lib/trading/angelRules";
import { getDb } from "../db";
import { num } from "./mappers";
import { getStatementBook } from "./statementBook";
import type { InstrumentOption } from "./trading";

export interface QuoteView {
  key: string;
  exchange: string;
  token: string;
  symbol: string;
  name: string;
  ltp: number | null;
  change: number;
  changePct: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  volume: number;
  avgPrice: number;
  lastQty: number;
  totBuyQty: number;
  totSellQty: number;
  upperCircuit: number;
  lowerCircuit: number;
  week52High: number;
  week52Low: number;
  depth: MarketDepth;
  feedTime: string | null;
  updatedAt: string | null;
}

export interface WatchItemView extends QuoteView {
  id: string;
  instrument: InstrumentOption | null;
}

export interface HoldingView {
  key: string;
  brokerAccountId: string;
  isin: string | null;
  account: string;
  symbol: string;
  exchange: string;
  token: string;
  quantity: number;
  avgPrice: number;
  ltp: number;
  invested: number;
  current: number;
  pnl: number;
  pnlPct: number;
  dayPnl: number;
  dayPct: number;
  instrument: InstrumentOption | null;
  /** "statement": from Angel's latest statement (no live API login), valued at Angel's closing rate. */
  source?: "live" | "statement";
  /** Statement date (YYYY-MM-DD) for statement rows. */
  asOf?: string;
}

export interface PositionView {
  key: string;
  account: string;
  symbol: string;
  exchange: string;
  productType: string;
  netQty: number;
  avgPrice: number;
  ltp: number;
  pnl: number;
  instrument: InstrumentOption | null;
}

export interface WatchlistTab {
  id: string;
  name: string;
  count: number;
}

export interface MarketData {
  indices: QuoteView[];
  /** The user's named watchlists (tabs), and which one `watchlist` holds. */
  watchlists: WatchlistTab[];
  activeWatchlistId: string | null;
  watchlist: WatchItemView[];
  holdings: HoldingView[];
  positions: PositionView[];
  quotesUpdatedAt: string | null;
}

const display = (symbol: string) => symbol.replace(/-(EQ|BE|BZ|SM|ST)$/, "");

export function toInstrumentOption(r: BrokerInstrument): InstrumentOption | null {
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

function quoteView(base: { exchange: string; token: string; symbol: string; name: string }, q: LiveQuote | undefined): QuoteView {
  return {
    key: quoteKey(base.exchange, base.token),
    exchange: base.exchange,
    token: base.token,
    symbol: display(base.symbol),
    name: base.name,
    ltp: q ? num(q.ltp) : null,
    change: q ? num(q.change) : 0,
    changePct: q?.changePct ?? 0,
    open: q ? num(q.open) : 0,
    high: q ? num(q.high) : 0,
    low: q ? num(q.low) : 0,
    prevClose: q ? num(q.prevClose) : 0,
    volume: q ? Number(q.volume) : 0,
    avgPrice: q ? num(q.avgPrice) : 0,
    lastQty: q?.lastQty ?? 0,
    totBuyQty: q ? Number(q.totBuyQty) : 0,
    totSellQty: q ? Number(q.totSellQty) : 0,
    upperCircuit: q ? num(q.upperCircuit) : 0,
    lowerCircuit: q ? num(q.lowerCircuit) : 0,
    week52High: q ? num(q.week52High) : 0,
    week52Low: q ? num(q.week52Low) : 0,
    depth: normalizeDepth(q?.depth),
    feedTime: q?.feedTime ? q.feedTime.toISOString() : null,
    updatedAt: q ? q.updatedAt.toISOString() : null,
  };
}

/** Everything the Trade screen shows live, for one user: indices, their watchlist, and the family's holdings and positions. */
export interface WatchlistData {
  watchlists: WatchlistTab[];
  activeWatchlistId: string | null;
  watchlist: WatchItemView[];
}

/** The user's named watchlists and the live rows of one of them (the side panel's data). */
export async function getWatchlistData(tenantId: string, userId: string, watchlistId?: string | null): Promise<WatchlistData> {
  const db = getDb();
  const lists = await db.watchlist.findMany({
    where: { tenantId, userId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, _count: { select: { items: true } } },
  });
  const active = lists.find((l) => l.id === watchlistId) ?? lists[0] ?? null;
  const watch = active
    ? await db.watchlistItem.findMany({ where: { tenantId, watchlistId: active.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
    : [];
  const keys = watch.map((w) => ({ exchange: w.exchange, token: w.token }));
  const [quotes, instruments] = keys.length
    ? await Promise.all([db.liveQuote.findMany({ where: { OR: keys } }), db.brokerInstrument.findMany({ where: { OR: keys } })])
    : [[] as LiveQuote[], [] as BrokerInstrument[]];
  const quoteBy = new Map(quotes.map((q) => [quoteKey(q.exchange, q.token), q]));
  const instBy = new Map(instruments.map((i) => [quoteKey(i.exchange, i.token), i]));
  return {
    watchlists: lists.map((l) => ({ id: l.id, name: l.name, count: l._count.items })),
    activeWatchlistId: active?.id ?? null,
    watchlist: watch.map((w) => {
      const inst = instBy.get(quoteKey(w.exchange, w.token));
      return { ...quoteView(w, quoteBy.get(quoteKey(w.exchange, w.token))), id: w.id, instrument: inst ? toInstrumentOption(inst) : null };
    }),
  };
}

export async function getMarketData(tenantId: string, userId: string, watchlistId?: string | null): Promise<MarketData> {
  const db = getDb();
  const lists = userId
    ? await db.watchlist.findMany({
        where: { tenantId, userId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, name: true, _count: { select: { items: true } } },
      })
    : [];
  const active = lists.find((l) => l.id === watchlistId) ?? lists[0] ?? null;
  const [watch, accounts, positions] = await Promise.all([
    active
      ? db.watchlistItem.findMany({ where: { tenantId, watchlistId: active.id }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
      : Promise.resolve([]),
    db.brokerAccount.findMany({ where: { tenantId }, select: { id: true, clientCode: true, ownerName: true, member: { select: { name: true } } } }),
    db.positionSnapshot.findMany({ where: { tenantId } }),
  ]);
  const label = new Map(accounts.map((a) => [a.id, `${a.member?.name ?? a.ownerName} · ${a.clientCode}`]));

  // Latest holdings snapshot per account.
  const latest = await db.holdingSnapshot.groupBy({ by: ["brokerAccountId"], where: { tenantId }, _max: { asOf: true } });
  const holdings = latest.length
    ? await db.holdingSnapshot.findMany({
        where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf! })) },
        include: { instrument: { select: { symbol: true, exchange: true, isin: true } } },
      })
    : [];

  const holdingKeys = holdings.filter((h) => h.externalId).map((h) => ({ exchange: h.instrument.exchange || "NSE", token: h.externalId! }));
  const lookups = [
    ...INDEX_INSTRUMENTS.map((i) => ({ exchange: i.exchange, token: i.token })),
    ...watch.map((w) => ({ exchange: w.exchange, token: w.token })),
    ...holdingKeys,
  ];
  const [quotes, instruments, positionInstruments] = await Promise.all([
    lookups.length ? db.liveQuote.findMany({ where: { OR: lookups } }) : Promise.resolve([] as LiveQuote[]),
    lookups.length ? db.brokerInstrument.findMany({ where: { OR: [...watch, ...holdingKeys].map((k) => ({ exchange: k.exchange, token: k.token })) } }) : Promise.resolve([] as BrokerInstrument[]),
    positions.length ? db.brokerInstrument.findMany({ where: { OR: positions.map((p) => ({ exchange: p.exchange, symbol: p.symbol })) } }) : Promise.resolve([] as BrokerInstrument[]),
  ]);
  const positionQuotes = positionInstruments.length
    ? await db.liveQuote.findMany({ where: { OR: positionInstruments.map((i) => ({ exchange: i.exchange, token: i.token })) } })
    : [];
  const quoteBy = new Map([...quotes, ...positionQuotes].map((q) => [quoteKey(q.exchange, q.token), q]));
  const instBy = new Map([...instruments, ...positionInstruments].map((i) => [quoteKey(i.exchange, i.token), i]));
  const instBySymbol = new Map(positionInstruments.map((i) => [`${i.exchange}:${i.symbol}`, i]));

  const holdingViews: HoldingView[] = holdings.map((h) => {
    const exchange = h.instrument.exchange || "NSE";
    const token = h.externalId ?? "";
    const q = token ? quoteBy.get(quoteKey(exchange, token)) : undefined;
    const quantity = num(h.quantity);
    const avgPrice = num(h.avgPrice);
    const ltp = q && num(q.ltp) > 0 ? num(q.ltp) : num(h.ltp);
    const invested = quantity * avgPrice;
    const current = quantity * ltp;
    const dayPct = q ? q.changePct : h.dayChangePct;
    const dayPnl = q ? quantity * num(q.change) : current - current / (1 + dayPct / 100);
    const inst = token ? instBy.get(quoteKey(exchange, token)) : undefined;
    return {
      key: `${h.brokerAccountId}:${h.instrumentId}`,
      brokerAccountId: h.brokerAccountId,
      isin: h.instrument.isin ?? null,
      account: label.get(h.brokerAccountId) ?? "",
      symbol: display(h.instrument.symbol),
      exchange,
      token,
      quantity,
      avgPrice,
      ltp,
      invested,
      current,
      pnl: current - invested,
      pnlPct: invested ? ((current - invested) / invested) * 100 : 0,
      dayPnl,
      dayPct,
      instrument: inst ? toInstrumentOption(inst) : null,
    };
  });

  const positionViews: PositionView[] = positions.map((p) => {
    const inst = instBySymbol.get(`${p.exchange}:${p.symbol}`);
    const q = inst ? quoteBy.get(quoteKey(inst.exchange, inst.token)) : undefined;
    const netQty = num(p.netQty);
    const snapLtp = num(p.ltp);
    const ltp = q && num(q.ltp) > 0 ? num(q.ltp) : snapLtp;
    return {
      key: p.id,
      account: label.get(p.brokerAccountId) ?? "",
      symbol: display(p.symbol),
      exchange: p.exchange,
      productType: p.productType,
      netQty,
      avgPrice: num(p.avgPrice),
      ltp,
      pnl: num(p.pnl) + (ltp - snapLtp) * netQty,
      instrument: inst ? toInstrumentOption(inst) : null,
    };
  });

  // Accounts without a live sync since Angel's latest statement: holdings from the statement.
  const statementViews = await statementHoldingViews(tenantId, label).catch(() => ({ views: [] as HoldingView[], accounts: new Set<string>() }));
  const liveViews = holdingViews.filter((h) => !statementViews.accounts.has(h.brokerAccountId));

  const newest = [...quoteBy.values()].reduce<Date | null>((m, q) => (!m || q.updatedAt > m ? q.updatedAt : m), null);
  return {
    indices: INDEX_INSTRUMENTS.map((i) => quoteView(i, quoteBy.get(quoteKey(i.exchange, i.token)))),
    watchlists: lists.map((l) => ({ id: l.id, name: l.name, count: l._count.items })),
    activeWatchlistId: active?.id ?? null,
    watchlist: watch.map((w) => {
      const inst = instBy.get(quoteKey(w.exchange, w.token));
      return { ...quoteView(w, quoteBy.get(quoteKey(w.exchange, w.token))), id: w.id, instrument: inst ? toInstrumentOption(inst) : null };
    }),
    holdings: [...liveViews.map((h) => ({ ...h, source: "live" as const })), ...statementViews.views].sort((a, b) => b.current - a.current),
    positions: positionViews,
    quotesUpdatedAt: newest ? newest.toISOString() : null,
  };
}

/** Statement holdings as HoldingView rows, linked to Angel's instrument list where the symbol is known. */
async function statementHoldingViews(tenantId: string, label: Map<string, string>): Promise<{ views: HoldingView[]; accounts: Set<string> }> {
  const book = await getStatementBook(tenantId);
  const inUse = [...book.values()].filter((a) => a.inUse);
  const accounts = new Set(inUse.map((a) => a.brokerAccountId));
  if (!inUse.length) return { views: [], accounts };
  const symbols = [...new Set(inUse.flatMap((a) => a.holdings.map((h) => h.symbol.toUpperCase())))];
  const instruments = symbols.length
    ? await getDb().brokerInstrument.findMany({
        where: {
          OR: [
            { exchange: "NSE", symbol: { in: symbols.flatMap((s) => [`${s}-EQ`, `${s}-BE`, s]) } },
            { exchange: "BSE", symbol: { in: symbols } },
          ],
        },
      })
    : [];
  const instFor = (symbol: string) => {
    const s = symbol.toUpperCase();
    return (
      instruments.find((i) => i.exchange === "NSE" && i.symbol === `${s}-EQ`) ??
      instruments.find((i) => i.exchange === "NSE" && (i.symbol === `${s}-BE` || i.symbol === s)) ??
      instruments.find((i) => i.exchange === "BSE" && i.symbol === s)
    );
  };
  const views: HoldingView[] = inUse.flatMap((a) =>
    a.holdings.map((h) => {
      const inst = instFor(h.symbol);
      const current = h.value;
      return {
        key: `${a.brokerAccountId}:stmt:${h.isin ?? h.symbol}`,
        brokerAccountId: a.brokerAccountId,
        isin: h.isin,
        account: label.get(a.brokerAccountId) ?? a.clientCode,
        symbol: h.symbol,
        exchange: inst?.exchange ?? "NSE",
        token: inst?.token ?? "",
        quantity: h.quantity,
        avgPrice: h.quantity ? h.buyValue / h.quantity : h.avgBuyPrice,
        ltp: h.closingRate,
        invested: h.buyValue,
        current,
        pnl: current - h.buyValue,
        pnlPct: h.buyValue ? ((current - h.buyValue) / h.buyValue) * 100 : 0,
        dayPnl: 0,
        dayPct: 0,
        instrument: inst ? toInstrumentOption(inst) : null,
        source: "statement" as const,
        asOf: a.asOf,
      };
    }),
  );
  return { views, accounts };
}

export interface ChartData {
  candles: Candle[];
  fetchedAt: string | null;
  error: string | null;
}

/** Candles for a chart. Marks the series as being watched so the office PC keeps it fresh. */
export async function getChart(exchange: string, token: string, interval: string): Promise<ChartData> {
  if (!intervalFor(interval)) return { candles: [], fetchedAt: null, error: "Unknown interval." };
  const db = getDb();
  const now = new Date();
  const series = await db.candleSeries.upsert({
    where: { exchange_token_interval: { exchange, token, interval } },
    update: { requestedAt: now },
    create: { exchange, token, interval, requestedAt: now },
  });
  return {
    candles: Array.isArray(series.candles) ? (series.candles as unknown as Candle[]) : [],
    fetchedAt: series.fetchedAt ? series.fetchedAt.toISOString() : null,
    error: series.error,
  };
}

/** The latest quote for one instrument (any symbol the engine is quoting). */
export async function getQuote(exchange: string, token: string, symbol: string, name: string): Promise<QuoteView> {
  const q = await getDb().liveQuote.findUnique({ where: { exchange_token: { exchange, token } } });
  return quoteView({ exchange, token, symbol, name }, q ?? undefined);
}
