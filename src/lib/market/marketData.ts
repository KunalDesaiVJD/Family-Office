// Pure helpers for live prices and charts, shared by the office PC's Angel
// engine (which fetches them) and the portal (which shows them).

export interface IndexInstrument {
  exchange: string;
  token: string;
  symbol: string;
  name: string;
}

/** Indices shown in the Trade screen's ticker. Always quoted by the engine. */
export const INDEX_INSTRUMENTS: readonly IndexInstrument[] = [
  { exchange: "NSE", token: "99926000", symbol: "NIFTY 50", name: "Nifty 50" },
  { exchange: "NSE", token: "99926009", symbol: "NIFTY BANK", name: "Nifty Bank" },
  { exchange: "BSE", token: "99919000", symbol: "SENSEX", name: "BSE Sensex" },
];

export interface CandleInterval {
  /** Angel's interval name. */
  key: string;
  label: string;
  /** How far back to load (kept inside Angel's per-request limit). */
  lookbackDays: number;
  /** How often to refresh while someone is viewing the chart. */
  refreshMs: number;
}

// Lookbacks stay inside Angel's per-request caps (1m 30 days, 5m 100, 15m and
// 30m 200, 1h 400, daily 2000). The weekly chart is built from daily candles.
export const CANDLE_INTERVALS: readonly CandleInterval[] = [
  { key: "ONE_MINUTE", label: "1m", lookbackDays: 5, refreshMs: 15_000 },
  { key: "FIVE_MINUTE", label: "5m", lookbackDays: 30, refreshMs: 30_000 },
  { key: "FIFTEEN_MINUTE", label: "15m", lookbackDays: 90, refreshMs: 60_000 },
  { key: "THIRTY_MINUTE", label: "30m", lookbackDays: 150, refreshMs: 90_000 },
  { key: "ONE_HOUR", label: "1h", lookbackDays: 365, refreshMs: 120_000 },
  { key: "ONE_DAY", label: "1D", lookbackDays: 1995, refreshMs: 600_000 },
];

export const DEFAULT_INTERVAL = "FIVE_MINUTE";

export function intervalFor(key: string): CandleInterval | undefined {
  return CANDLE_INTERVALS.find((i) => i.key === key);
}

/** A chart is kept fresh for this long after the portal last asked for it. */
export const CHART_WATCH_MS = 2 * 60_000;

const IST_OFFSET_MS = 330 * 60_000;

/** "yyyy-MM-dd HH:mm" in India time, the format Angel's candle API expects. */
export function angelDateTime(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");
}

/** True on weekdays between 09:00 and 23:35 India time (equity, F&O, currency and MCX sessions). */
export function marketHours(now = Date.now()): boolean {
  const ist = new Date(now + IST_OFFSET_MS);
  const day = ist.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return minutes >= 9 * 60 && minutes <= 23 * 60 + 35;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/** Angel's feed time, e.g. "14-Dec-2026 14:41:26" (India time). */
export function parseFeedTime(value: unknown): Date | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(value ?? "").trim());
  if (!m) return null;
  const month = MONTHS[m[2].toUpperCase()];
  if (month === undefined) return null;
  const utc = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) - IST_OFFSET_MS;
  return new Date(utc);
}

export interface NormalizedQuote {
  exchange: string;
  token: string;
  symbol: string;
  ltp: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  changePct: number;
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
  depth: MarketDepth;
  feedTime: Date | null;
}

export interface DepthLevel {
  price: number;
  quantity: number;
  orders: number;
}

export interface MarketDepth {
  buy: DepthLevel[];
  sell: DepthLevel[];
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** One row of Angel's market quote reply (FULL mode). */
export function normalizeQuote(row: Record<string, unknown>): NormalizedQuote | null {
  const exchange = String(row.exchange ?? "");
  const token = String(row.symbolToken ?? "");
  if (!exchange || !token) return null;
  const ltp = n(row.ltp);
  const prevClose = n(row.close);
  const change = row.netChange !== undefined ? n(row.netChange) : prevClose ? ltp - prevClose : 0;
  const changePct = row.percentChange !== undefined ? n(row.percentChange) : prevClose ? (change / prevClose) * 100 : 0;
  return {
    exchange,
    token,
    symbol: String(row.tradingSymbol ?? ""),
    ltp,
    open: n(row.open),
    high: n(row.high),
    low: n(row.low),
    prevClose,
    change,
    changePct,
    volume: Math.round(n(row.tradeVolume)),
    avgPrice: n(row.avgPrice),
    lastQty: Math.round(n(row.lastTradeQty)),
    totBuyQty: Math.round(n(row.totBuyQuan)),
    totSellQty: Math.round(n(row.totSellQuan)),
    upperCircuit: n(row.upperCircuit),
    lowerCircuit: n(row.lowerCircuit),
    week52High: n(row["52WeekHigh"]),
    week52Low: n(row["52WeekLow"]),
    openInterest: Math.round(n(row.opnInterest)),
    depth: normalizeDepth(row.depth),
    feedTime: parseFeedTime(row.exchFeedTime),
  };
}

function levels(value: unknown): DepthLevel[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 5)
    .map((l: Record<string, unknown>) => ({ price: n(l?.price), quantity: Math.round(n(l?.quantity)), orders: Math.round(n(l?.orders)) }));
}

/** Angel's depth { buy: [...5], sell: [...5] }. */
export function normalizeDepth(value: unknown): MarketDepth {
  const d = (value ?? {}) as Record<string, unknown>;
  return { buy: levels(d.buy), sell: levels(d.sell) };
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Angel candle rows ["2026-12-14T09:15:00+05:30", o, h, l, c, v] to candles, oldest first. */
export function normalizeCandles(rows: readonly unknown[]): Candle[] {
  const out: Candle[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const time = Date.parse(String(r[0]));
    if (!Number.isFinite(time)) continue;
    out.push({ time, open: n(r[1]), high: n(r[2]), low: n(r[3]), close: n(r[4]), volume: n(r[5]) });
  }
  return out.sort((a, b) => a.time - b.time);
}

export const quoteKey = (exchange: string, token: string) => `${exchange}:${token}`;
