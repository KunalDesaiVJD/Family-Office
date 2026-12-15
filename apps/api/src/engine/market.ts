// Live prices and chart candles for the Trade screen. The engine is the only
// thing that calls Angel's market data APIs.
//
// Prices stream from Angel's SmartStream WebSocket tick by tick. Each tick is
// pushed to open browsers within about 150 ms (Postgres NOTIFY -> portal SSE
// /api/live) and saved to LiveQuote every second for screens that load fresh.
// If the stream is down, the engine falls back to polling the quote API
// every second, so prices never stop.
import { Prisma, type PrismaClient } from "@prisma/client";
import {
  angelDateTime,
  CHART_WATCH_MS,
  chunk,
  INDEX_INSTRUMENTS,
  intervalFor,
  marketHours,
  normalizeCandles,
  normalizeQuote,
  quoteKey,
} from "../../../../src/lib/market/marketData";
import { batchTicks, toLiveTick, type StreamTick } from "../../../../src/lib/market/smartStream";
import { notifyTicks } from "../live/notify";
import type { AccountSessions, LinkedAccount } from "./accounts";
import { log } from "./config";
import { SmartStream } from "./smartStream";

interface Wanted {
  exchange: string;
  token: string;
}

/** Every instrument someone may be looking at: indices, watchlists, price alerts, holdings, positions, open orders and open charts. */
async function wantedInstruments(db: PrismaClient): Promise<Wanted[]> {
  const since = new Date(Date.now() - 36 * 3_600_000);
  const [watch, alerts, holdings, positions, orders, charts] = await Promise.all([
    db.watchlistItem.findMany({ select: { exchange: true, token: true } }),
    db.priceAlert.findMany({ where: { status: "ACTIVE" }, select: { exchange: true, token: true } }),
    db.holdingSnapshot.findMany({
      where: { asOf: { gte: since }, externalId: { not: null } },
      select: { externalId: true, instrument: { select: { exchange: true } } },
    }),
    db.positionSnapshot.findMany({ select: { symbol: true, exchange: true } }),
    db.order.findMany({
      where: { status: { in: ["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"] }, symbolToken: { not: null } },
      select: { exchange: true, symbolToken: true },
    }),
    db.candleSeries.findMany({ where: { requestedAt: { gte: new Date(Date.now() - CHART_WATCH_MS) } }, select: { exchange: true, token: true } }),
  ]);
  const positionTokens = positions.length
    ? await db.brokerInstrument.findMany({
        where: { OR: positions.map((p) => ({ exchange: p.exchange, symbol: p.symbol })) },
        select: { exchange: true, token: true },
      })
    : [];

  const all: Wanted[] = [
    ...INDEX_INSTRUMENTS,
    ...watch,
    ...alerts,
    ...holdings.map((h) => ({ exchange: h.instrument.exchange || "NSE", token: h.externalId! })),
    ...positionTokens,
    ...orders.map((o) => ({ exchange: o.exchange ?? "", token: o.symbolToken! })),
    ...charts,
  ];
  const seen = new Map<string, Wanted>();
  for (const w of all) if (w.exchange && w.token) seen.set(quoteKey(w.exchange, w.token), { exchange: w.exchange, token: w.token });
  return [...seen.values()];
}

/** A stream tick merged onto the last known quote, ready to save. */
interface Merged {
  exchange: string;
  token: string;
  ltp: number;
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
  openInterest: number;
  depth: unknown;
  feedTime: Date;
}

const PUSH_MS = 150;
const SAVE_MS = 1_000;
const WATCH_REFRESH_MS = 5_000;

export class MarketFeed {
  private lastQuote = 0;
  private lastWatch = 0;
  private readonly stream: SmartStream;
  private latest = new Map<string, Merged>();
  private toPush = new Map<string, StreamTick>();
  private toSave = new Set<string>();

  constructor(
    private readonly db: PrismaClient,
    private readonly sessions: AccountSessions,
  ) {
    this.stream = new SmartStream(
      async (fresh) => {
        const account = await this.account();
        if (!account) return null;
        const client = await this.sessions.client(account);
        if (fresh) {
          client.dropSession();
          return (await this.sessions.client(account)).streamHeaders();
        }
        return client.streamHeaders();
      },
      (tick) => this.onTick(tick),
    );
    setInterval(() => void this.push(), PUSH_MS).unref?.();
    setInterval(() => void this.save().catch((e) => log(`Saving live quotes failed: ${e instanceof Error ? e.message : e}`)), SAVE_MS).unref?.();
  }

  /** Market data needs one logged-in session; any linked account will do. */
  private async account(): Promise<LinkedAccount | null> {
    const accounts = await this.sessions.linkedAccounts();
    return accounts[0] ?? null;
  }

  private onTick(t: StreamTick): void {
    const key = quoteKey(t.exchange, t.token);
    const prev = this.latest.get(key);
    const merged: Merged = {
      exchange: t.exchange,
      token: t.token,
      ltp: t.ltp,
      open: t.open ?? prev?.open ?? 0,
      high: t.high ?? prev?.high ?? 0,
      low: t.low ?? prev?.low ?? 0,
      prevClose: t.prevClose ?? prev?.prevClose ?? 0,
      volume: t.volume ?? prev?.volume ?? 0,
      avgPrice: t.avgPrice ?? prev?.avgPrice ?? 0,
      lastQty: t.lastQty ?? prev?.lastQty ?? 0,
      totBuyQty: t.totBuyQty ?? prev?.totBuyQty ?? 0,
      totSellQty: t.totSellQty ?? prev?.totSellQty ?? 0,
      upperCircuit: t.upperCircuit ?? prev?.upperCircuit ?? 0,
      lowerCircuit: t.lowerCircuit ?? prev?.lowerCircuit ?? 0,
      week52High: t.week52High ?? prev?.week52High ?? 0,
      week52Low: t.week52Low ?? prev?.week52Low ?? 0,
      openInterest: t.openInterest ?? prev?.openInterest ?? 0,
      depth: t.depth ?? prev?.depth ?? { buy: [], sell: [] },
      feedTime: new Date(t.at > 0 ? t.at : Date.now()),
    };
    this.latest.set(key, merged);
    this.toPush.set(key, t);
    this.toSave.add(key);
  }

  /** Send the newest tick per instrument to open browsers. */
  private async push(): Promise<void> {
    if (this.toPush.size === 0) return;
    const ticks = [...this.toPush.values()].map(toLiveTick);
    this.toPush.clear();
    for (const batch of batchTicks(ticks)) await notifyTicks(this.db, batch);
  }

  /** Save streamed quotes to LiveQuote, once a second. */
  private async save(): Promise<void> {
    if (this.toSave.size === 0) return;
    const keys = [...this.toSave];
    this.toSave.clear();
    const rows = keys.map((k) => this.latest.get(k)).filter((m): m is Merged => Boolean(m));
    await this.db.$transaction(
      rows.map((m) => {
        const change = m.prevClose ? m.ltp - m.prevClose : 0;
        const data = {
          ltp: new Prisma.Decimal(m.ltp),
          open: new Prisma.Decimal(m.open),
          high: new Prisma.Decimal(m.high),
          low: new Prisma.Decimal(m.low),
          prevClose: new Prisma.Decimal(m.prevClose),
          change: new Prisma.Decimal(change.toFixed(4)),
          changePct: m.prevClose ? (change / m.prevClose) * 100 : 0,
          volume: BigInt(Math.round(m.volume)),
          avgPrice: new Prisma.Decimal(m.avgPrice),
          lastQty: Math.round(m.lastQty),
          totBuyQty: BigInt(Math.round(m.totBuyQty)),
          totSellQty: BigInt(Math.round(m.totSellQty)),
          upperCircuit: new Prisma.Decimal(m.upperCircuit),
          lowerCircuit: new Prisma.Decimal(m.lowerCircuit),
          week52High: new Prisma.Decimal(m.week52High),
          week52Low: new Prisma.Decimal(m.week52Low),
          openInterest: BigInt(Math.round(m.openInterest)),
          depth: m.depth as Prisma.InputJsonValue,
          feedTime: m.feedTime,
        };
        return this.db.liveQuote.upsert({
          where: { exchange_token: { exchange: m.exchange, token: m.token } },
          update: data,
          create: { exchange: m.exchange, token: m.token, symbol: "", ...data },
        });
      }),
    );
  }

  /**
   * Runs every second: keeps the stream subscribed to what screens watch,
   * and polls the quote API only when the stream is not delivering.
   */
  async refreshQuotes(): Promise<void> {
    const account = await this.account();
    if (!account) return;
    const open = marketHours();
    if (Date.now() - this.lastWatch >= WATCH_REFRESH_MS) {
      this.lastWatch = Date.now();
      const wanted = await wantedInstruments(this.db);
      await this.stream.watch(wanted);
    }
    // Stream is live: ticks arrive by themselves. Outside market hours the
    // stream is quiet, so a slow poll keeps closing prices current.
    const streaming = this.stream.healthy && (!open || Date.now() - this.stream.lastTickAt < 5_000);
    const gap = !open ? 60_000 : streaming ? Infinity : 1_000;
    if (Date.now() - this.lastQuote < gap) return;
    this.lastQuote = Date.now();
    await this.pollQuotes(account);
  }

  /** Fallback: quotes (with 5-level depth) from the REST quote API. */
  private async pollQuotes(account: LinkedAccount): Promise<void> {
    const wanted = await wantedInstruments(this.db);
    const changed: string[] = [];
    for (const batch of chunk(wanted, 50)) {
      const exchangeTokens: Record<string, string[]> = {};
      for (const w of batch) (exchangeTokens[w.exchange] ??= []).push(w.token);
      const rows = await this.sessions.withClient(account, (c) => c.marketQuote(exchangeTokens));
      const quotes = rows.map(normalizeQuote).filter((q) => q !== null);
      await this.db.$transaction(
        quotes.map((q) => {
          const data = {
            symbol: q.symbol,
            ltp: new Prisma.Decimal(q.ltp),
            open: new Prisma.Decimal(q.open),
            high: new Prisma.Decimal(q.high),
            low: new Prisma.Decimal(q.low),
            prevClose: new Prisma.Decimal(q.prevClose),
            change: new Prisma.Decimal(q.change.toFixed(4)),
            changePct: q.changePct,
            volume: BigInt(q.volume),
            avgPrice: new Prisma.Decimal(q.avgPrice),
            lastQty: q.lastQty,
            totBuyQty: BigInt(q.totBuyQty),
            totSellQty: BigInt(q.totSellQty),
            upperCircuit: new Prisma.Decimal(q.upperCircuit),
            lowerCircuit: new Prisma.Decimal(q.lowerCircuit),
            week52High: new Prisma.Decimal(q.week52High),
            week52Low: new Prisma.Decimal(q.week52Low),
            openInterest: BigInt(q.openInterest),
            depth: q.depth as unknown as Prisma.InputJsonValue,
            feedTime: q.feedTime,
          };
          return this.db.liveQuote.upsert({
            where: { exchange_token: { exchange: q.exchange, token: q.token } },
            update: data,
            create: { exchange: q.exchange, token: q.token, ...data },
          });
        }),
      );
      // Polled quotes reach open screens the same way as streamed ticks.
      for (const q of quotes) {
        this.onTick({
          exchange: q.exchange,
          token: q.token,
          mode: 3,
          at: q.feedTime?.getTime() ?? Date.now(),
          ltp: q.ltp,
          open: q.open,
          high: q.high,
          low: q.low,
          prevClose: q.prevClose,
          volume: q.volume,
          avgPrice: q.avgPrice,
          lastQty: q.lastQty,
          totBuyQty: q.totBuyQty,
          totSellQty: q.totSellQty,
          openInterest: q.openInterest,
          depth: q.depth,
          upperCircuit: q.upperCircuit,
          lowerCircuit: q.lowerCircuit,
          week52High: q.week52High,
          week52Low: q.week52Low,
        });
        changed.push(quoteKey(q.exchange, q.token));
      }
    }
    // Already saved above; only the push is needed.
    for (const k of changed) this.toSave.delete(k);
  }

  /** Fetch candles for charts someone has open, oldest-refreshed first, a few per pass. */
  async refreshCandles(): Promise<void> {
    const open = await this.db.candleSeries.findMany({
      where: { requestedAt: { gte: new Date(Date.now() - CHART_WATCH_MS) } },
      orderBy: { fetchedAt: { sort: "asc", nulls: "first" } },
      take: 10,
    });
    const due = open
      .filter((s) => {
        const interval = intervalFor(s.interval);
        if (!interval) return false;
        return !s.fetchedAt || Date.now() - s.fetchedAt.getTime() >= (marketHours() ? interval.refreshMs : 15 * 60_000);
      })
      .slice(0, 3);
    if (due.length === 0) return;
    const account = await this.account();
    if (!account) return;

    for (const series of due) {
      const interval = intervalFor(series.interval)!;
      try {
        const rows = await this.sessions.withClient(account, (c) =>
          c.candles({
            exchange: series.exchange,
            token: series.token,
            interval: interval.key,
            from: angelDateTime(Date.now() - interval.lookbackDays * 86_400_000),
            to: angelDateTime(Date.now()),
          }),
        );
        const candles = normalizeCandles(rows);
        await this.db.candleSeries.update({
          where: { id: series.id },
          data: { candles: candles as unknown as Prisma.InputJsonValue, fetchedAt: new Date(), error: null },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(`Chart ${series.exchange}:${series.token} ${series.interval} failed: ${message}`);
        await this.db.candleSeries.update({ where: { id: series.id }, data: { fetchedAt: new Date(), error: message } });
      }
    }
  }
}
