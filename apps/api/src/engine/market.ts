// Live prices and chart candles for the Trade screen. The engine is the only
// thing that calls Angel's market data APIs; the portal reads the LiveQuote
// and CandleSeries tables it fills.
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
import type { AccountSessions, LinkedAccount } from "./accounts";
import { log } from "./config";

interface Wanted {
  exchange: string;
  token: string;
}

/** Every instrument someone may be looking at: indices, watchlists, holdings, positions, open orders and open charts. */
async function wantedInstruments(db: PrismaClient): Promise<Wanted[]> {
  const since = new Date(Date.now() - 36 * 3_600_000);
  const [watch, holdings, positions, orders, charts] = await Promise.all([
    db.watchlistItem.findMany({ select: { exchange: true, token: true } }),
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
    ...holdings.map((h) => ({ exchange: h.instrument.exchange || "NSE", token: h.externalId! })),
    ...positionTokens,
    ...orders.map((o) => ({ exchange: o.exchange ?? "", token: o.symbolToken! })),
    ...charts,
  ];
  const seen = new Map<string, Wanted>();
  for (const w of all) if (w.exchange && w.token) seen.set(quoteKey(w.exchange, w.token), { exchange: w.exchange, token: w.token });
  return [...seen.values()];
}

export class MarketFeed {
  private lastQuote = 0;

  constructor(
    private readonly db: PrismaClient,
    private readonly sessions: AccountSessions,
  ) {}

  /** Market data needs one logged-in session; any linked account will do. */
  private async account(): Promise<LinkedAccount | null> {
    const accounts = await this.sessions.linkedAccounts();
    return accounts[0] ?? null;
  }

  /** Refresh quotes (with 5-level depth): every second in market hours, every minute otherwise. */
  async refreshQuotes(): Promise<void> {
    const gap = marketHours() ? 1_000 : 60_000;
    if (Date.now() - this.lastQuote < gap) return;
    this.lastQuote = Date.now();
    const account = await this.account();
    if (!account) return;

    const wanted = await wantedInstruments(this.db);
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
    }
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
