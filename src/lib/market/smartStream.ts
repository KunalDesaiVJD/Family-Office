// Angel One SmartStream (WebSocket 2.0) ticks: the binary packet parser used
// by the office PC's engine, and the compact tick shape that travels from the
// PC to every open browser. Pure code with no I/O, so both sides share it.
//
// Packet layout (little endian), from Angel's SmartStream docs and SDK:
//   0      subscription mode (1 LTP, 2 Quote, 3 Snap Quote)
//   1      exchange type
//   2-26   token, NUL-terminated ASCII
//   27     sequence number (int64)
//   35     exchange timestamp, epoch ms (int64)
//   43     last traded price (int64, paise)
//   Quote and Snap Quote add:
//   51 last traded qty, 59 average price, 67 volume (int64),
//   75 total buy qty, 83 total sell qty (float64),
//   91 open, 99 high, 107 low, 115 previous close (int64, paise)
//   Snap Quote adds:
//   123 last traded time, 131 open interest, 139 OI change (int64),
//   147-346 best five: 10 packets of 20 bytes
//     (flag uint16, qty int64, price int64, orders uint16),
//   347 upper circuit, 355 lower circuit, 363 52-week high, 371 52-week low.
import type { DepthLevel, MarketDepth } from "./marketData";

export const STREAM_URL = "wss://smartapisocket.angelone.in/smart-stream";
export const STREAM_MODE_SNAP_QUOTE = 3;
/** Angel allows up to 1000 token subscriptions per connection. */
export const STREAM_MAX_TOKENS = 1000;

/** Our exchange names (as in Angel's scrip master) to SmartStream exchange types. */
export const STREAM_EXCHANGE_TYPES: Record<string, number> = {
  NSE: 1,
  NFO: 2,
  BSE: 3,
  BFO: 4,
  MCX: 5,
  NCDEX: 7,
  CDS: 13,
};
const EXCHANGE_BY_TYPE: Record<number, string> = Object.fromEntries(
  Object.entries(STREAM_EXCHANGE_TYPES).map(([name, type]) => [type, name]),
);

export interface StreamTick {
  exchange: string;
  token: string;
  mode: number;
  ltp: number;
  /** Exchange time of the tick, epoch ms. */
  at: number;
  lastQty?: number;
  avgPrice?: number;
  volume?: number;
  totBuyQty?: number;
  totSellQty?: number;
  open?: number;
  high?: number;
  low?: number;
  prevClose?: number;
  openInterest?: number;
  depth?: MarketDepth;
  upperCircuit?: number;
  lowerCircuit?: number;
  week52High?: number;
  week52Low?: number;
}

const int64 = (v: DataView, at: number) => Number(v.getBigInt64(at, true));

/** Parse one binary SmartStream packet. Returns null for anything that is not a tick. */
export function parseStreamPacket(data: ArrayBuffer | Uint8Array): StreamTick | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 51) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mode = v.getUint8(0);
  const exchange = EXCHANGE_BY_TYPE[v.getUint8(1)];
  if (!exchange) return null;
  let token = "";
  for (let i = 2; i < 27; i++) {
    const c = bytes[i];
    if (c === 0) break;
    token += String.fromCharCode(c);
  }
  if (!token) return null;
  // Currency derivatives are quoted in 1/10^7 rupees, everything else in paise.
  const div = exchange === "CDS" ? 1e7 : 100;
  const money = (at: number) => int64(v, at) / div;

  const tick: StreamTick = { exchange, token, mode, at: int64(v, 35), ltp: money(43) };
  if (mode >= 2 && bytes.byteLength >= 123) {
    tick.lastQty = int64(v, 51);
    tick.avgPrice = money(59);
    tick.volume = int64(v, 67);
    tick.totBuyQty = Math.round(v.getFloat64(75, true));
    tick.totSellQty = Math.round(v.getFloat64(83, true));
    tick.open = money(91);
    tick.high = money(99);
    tick.low = money(107);
    tick.prevClose = money(115);
  }
  if (mode === 3 && bytes.byteLength >= 379) {
    tick.openInterest = int64(v, 131);
    tick.depth = parseBestFive(v, 147, div);
    tick.upperCircuit = money(347);
    tick.lowerCircuit = money(355);
    tick.week52High = money(363);
    tick.week52Low = money(371);
  }
  return tick;
}

/**
 * Best five bids and offers. Angel marks each level with a side flag; which
 * value means "buy" has differed between Angel's docs and SDKs, so the side
 * whose prices are lower is taken as the bids.
 */
function parseBestFive(v: DataView, start: number, div: number): MarketDepth {
  const groups = new Map<number, DepthLevel[]>();
  for (let i = 0; i < 10; i++) {
    const at = start + i * 20;
    const flag = v.getUint16(at, true);
    const level: DepthLevel = { quantity: int64(v, at + 2), price: int64(v, at + 10) / div, orders: v.getUint16(at + 18, true) };
    if (!groups.has(flag)) groups.set(flag, []);
    if (level.price > 0 || level.quantity > 0) groups.get(flag)!.push(level);
  }
  const sides = [...groups.values()];
  if (sides.length < 2) return { buy: (sides[0] ?? []).slice(0, 5), sell: [] };
  const top = (l: DepthLevel[]) => (l.length ? Math.max(...l.map((x) => x.price)) : 0);
  const [a, b] = sides;
  const [buy, sell] = top(a) <= top(b) ? [a, b] : [b, a];
  buy.sort((x, y) => y.price - x.price);
  sell.sort((x, y) => x.price - y.price);
  return { buy: buy.slice(0, 5), sell: sell.slice(0, 5) };
}

/** Subscribe request for SmartStream, grouped by exchange type. */
export function subscribeRequest(action: 0 | 1, keys: readonly { exchange: string; token: string }[], correlationID = "fwosfeed01") {
  const byType = new Map<number, string[]>();
  for (const k of keys) {
    const type = STREAM_EXCHANGE_TYPES[k.exchange];
    if (!type) continue;
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type)!.push(k.token);
  }
  return {
    correlationID,
    action,
    params: {
      mode: STREAM_MODE_SNAP_QUOTE,
      tokenList: [...byType.entries()].map(([exchangeType, tokens]) => ({ exchangeType, tokens })),
    },
  };
}

// --- PC to browser ----------------------------------------------------------

/**
 * A tick as it travels to the browser: short keys so a batch fits in one
 * Postgres notification (8 KB). k = "EXCHANGE:token".
 */
export interface LiveTick {
  k: string;
  l: number;
  t: number;
  o?: number;
  h?: number;
  lo?: number;
  pc?: number;
  v?: number;
  ap?: number;
  lq?: number;
  bq?: number;
  sq?: number;
  uc?: number;
  lc?: number;
  /** Depth: [price, quantity, orders] per level. */
  b?: [number, number, number][];
  s?: [number, number, number][];
}

const levelsOut = (l: DepthLevel[]) => l.map((x) => [x.price, x.quantity, x.orders] as [number, number, number]);
const levelsIn = (l: [number, number, number][]) => l.map(([price, quantity, orders]) => ({ price, quantity, orders }));

export function toLiveTick(t: StreamTick): LiveTick {
  const out: LiveTick = { k: `${t.exchange}:${t.token}`, l: t.ltp, t: t.at };
  if (t.open !== undefined) {
    out.o = t.open;
    out.h = t.high;
    out.lo = t.low;
    out.pc = t.prevClose;
    out.v = t.volume;
    out.ap = t.avgPrice;
    out.lq = t.lastQty;
    out.bq = t.totBuyQty;
    out.sq = t.totSellQty;
  }
  if (t.depth) {
    out.b = levelsOut(t.depth.buy);
    out.s = levelsOut(t.depth.sell);
    out.uc = t.upperCircuit;
    out.lc = t.lowerCircuit;
  }
  return out;
}

/** Split ticks into batches whose JSON stays under maxBytes. */
export function batchTicks(ticks: readonly LiveTick[], maxBytes = 7000): LiveTick[][] {
  const batches: LiveTick[][] = [];
  let current: LiveTick[] = [];
  let size = 0;
  for (const t of ticks) {
    const len = JSON.stringify(t).length + 1;
    if (current.length && size + len > maxBytes) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(t);
    size += len;
  }
  if (current.length) batches.push(current);
  return batches;
}

/** The fields of a screen quote that a tick can update. */
export interface TickableQuote {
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
  depth: MarketDepth;
  feedTime: string | null;
  updatedAt: string | null;
}

/** Apply a live tick to a quote on screen. */
export function applyTick<Q extends TickableQuote>(q: Q, t: LiveTick): Q {
  const prevClose = t.pc && t.pc > 0 ? t.pc : q.prevClose;
  const change = prevClose ? t.l - prevClose : q.change;
  return {
    ...q,
    ltp: t.l,
    prevClose,
    change,
    changePct: prevClose ? (change / prevClose) * 100 : q.changePct,
    open: t.o ?? q.open,
    high: t.h ?? q.high,
    low: t.lo ?? q.low,
    volume: t.v ?? q.volume,
    avgPrice: t.ap ?? q.avgPrice,
    lastQty: t.lq ?? q.lastQty,
    totBuyQty: t.bq ?? q.totBuyQty,
    totSellQty: t.sq ?? q.totSellQty,
    upperCircuit: t.uc ?? q.upperCircuit,
    lowerCircuit: t.lc ?? q.lowerCircuit,
    depth: t.b && t.s ? { buy: levelsIn(t.b), sell: levelsIn(t.s) } : q.depth,
    feedTime: new Date(t.t > 0 ? t.t : Date.now()).toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
