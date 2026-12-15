// Chart indicators, computed from candles in the browser. Pure functions:
// each returns one value per candle (null until enough history exists).

import type { Candle } from "./marketData";

export type Series = (number | null)[];

export function sma(values: number[], n: number): Series {
  const out: Series = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    out.push(i >= n - 1 ? sum / n : null);
  }
  return out;
}

export function ema(values: number[], n: number): Series {
  const out: Series = [];
  const k = 2 / (n + 1);
  let prev: number | null = null;
  let seed = 0;
  for (let i = 0; i < values.length; i++) {
    if (prev === null) {
      seed += values[i];
      if (i === n - 1) prev = seed / n;
      out.push(prev);
    } else {
      prev = values[i] * k + prev * (1 - k);
      out.push(prev);
    }
  }
  return out;
}

/** Wilder's smoothing (RSI, ATR). */
function rma(values: number[], n: number): Series {
  const out: Series = [];
  let prev: number | null = null;
  let seed = 0;
  for (let i = 0; i < values.length; i++) {
    if (prev === null) {
      seed += values[i];
      if (i === n - 1) prev = seed / n;
      out.push(prev);
    } else {
      prev = (prev * (n - 1) + values[i]) / n;
      out.push(prev);
    }
  }
  return out;
}

export function rsi(closes: number[], n = 14): Series {
  const gains: number[] = [0];
  const losses: number[] = [0];
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gains.push(Math.max(d, 0));
    losses.push(Math.max(-d, 0));
  }
  const g = rma(gains.slice(1), n);
  const l = rma(losses.slice(1), n);
  return [null, ...g.map((gv, i) => (gv === null || l[i] === null ? null : l[i] === 0 ? 100 : 100 - 100 / (1 + gv / (l[i] as number))))];
}

export function macd(closes: number[], fast = 12, slow = 26, signal = 9): { macd: Series; signal: Series; hist: Series } {
  const f = ema(closes, fast);
  const s = ema(closes, slow);
  const line = closes.map((_, i) => (f[i] === null || s[i] === null ? null : (f[i] as number) - (s[i] as number)));
  const start = line.findIndex((v) => v !== null);
  const sig: Series = closes.map(() => null);
  if (start >= 0) {
    const e = ema(line.slice(start) as number[], signal);
    e.forEach((v, i) => (sig[start + i] = v));
  }
  return { macd: line, signal: sig, hist: line.map((v, i) => (v === null || sig[i] === null ? null : v - (sig[i] as number))) };
}

export function bollinger(closes: number[], n = 20, mult = 2): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(closes, n);
  const upper: Series = [];
  const lower: Series = [];
  for (let i = 0; i < closes.length; i++) {
    const m = mid[i];
    if (m === null) {
      upper.push(null);
      lower.push(null);
      continue;
    }
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (closes[j] - m) ** 2;
    const sd = Math.sqrt(sq / n);
    upper.push(m + mult * sd);
    lower.push(m - mult * sd);
  }
  return { mid, upper, lower };
}

export function atr(c: Candle[], n = 14): Series {
  const tr = c.map((k, i) => (i === 0 ? k.high - k.low : Math.max(k.high - k.low, Math.abs(k.high - c[i - 1].close), Math.abs(k.low - c[i - 1].close))));
  return rma(tr, n);
}

/** Supertrend line and direction (1 up, -1 down). */
export function supertrend(c: Candle[], n = 10, mult = 3): { line: Series; dir: (1 | -1 | null)[] } {
  const a = atr(c, n);
  const line: Series = [];
  const dir: (1 | -1 | null)[] = [];
  let upPrev = 0;
  let dnPrev = 0;
  let d: 1 | -1 = 1;
  for (let i = 0; i < c.length; i++) {
    const v = a[i];
    if (v === null) {
      line.push(null);
      dir.push(null);
      continue;
    }
    const mid = (c[i].high + c[i].low) / 2;
    let up = mid - mult * v;
    let dn = mid + mult * v;
    const prevClose = i > 0 ? c[i - 1].close : c[i].close;
    if (upPrev && prevClose > upPrev) up = Math.max(up, upPrev);
    if (dnPrev && prevClose < dnPrev) dn = Math.min(dn, dnPrev);
    if (d === -1 && c[i].close > dnPrev && dnPrev) d = 1;
    else if (d === 1 && c[i].close < upPrev && upPrev) d = -1;
    line.push(d === 1 ? up : dn);
    dir.push(d);
    upPrev = up;
    dnPrev = dn;
  }
  return { line, dir };
}

/** VWAP that restarts each trading day (India time). */
export function vwap(c: Candle[]): Series {
  const out: Series = [];
  let day = "";
  let pv = 0;
  let vol = 0;
  for (const k of c) {
    const d = new Date(k.time + 330 * 60_000).toISOString().slice(0, 10);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const tp = (k.high + k.low + k.close) / 3;
    pv += tp * k.volume;
    vol += k.volume;
    out.push(vol ? pv / vol : null);
  }
  return out;
}

export function obv(c: Candle[]): Series {
  let v = 0;
  return c.map((k, i) => {
    if (i > 0) v += k.close > c[i - 1].close ? k.volume : k.close < c[i - 1].close ? -k.volume : 0;
    return v;
  });
}

/** Weekly candles (Monday-start weeks, India time) from daily candles. */
export function toWeekly(daily: Candle[]): Candle[] {
  const out: Candle[] = [];
  let key = "";
  for (const k of daily) {
    const d = new Date(k.time + 330 * 60_000);
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const wk = monday.toISOString().slice(0, 10);
    const last = out[out.length - 1];
    if (wk !== key || !last) {
      key = wk;
      out.push({ ...k });
    } else {
      last.high = Math.max(last.high, k.high);
      last.low = Math.min(last.low, k.low);
      last.close = k.close;
      last.volume += k.volume;
    }
  }
  return out;
}

export type IndicatorKey = "SMA20" | "SMA50" | "SMA200" | "EMA9" | "EMA21" | "VWAP" | "BB" | "ST" | "RSI" | "MACD" | "ATR" | "OBV";

export interface IndicatorDef {
  key: IndicatorKey;
  label: string;
  /** Drawn over the price, or in a pane of its own below it. */
  pane: "price" | "own";
}

export const INDICATORS: readonly IndicatorDef[] = [
  { key: "SMA20", label: "SMA 20", pane: "price" },
  { key: "SMA50", label: "SMA 50", pane: "price" },
  { key: "SMA200", label: "SMA 200", pane: "price" },
  { key: "EMA9", label: "EMA 9", pane: "price" },
  { key: "EMA21", label: "EMA 21", pane: "price" },
  { key: "VWAP", label: "VWAP", pane: "price" },
  { key: "BB", label: "Bollinger Bands (20, 2)", pane: "price" },
  { key: "ST", label: "Supertrend (10, 3)", pane: "price" },
  { key: "RSI", label: "RSI (14)", pane: "own" },
  { key: "MACD", label: "MACD (12, 26, 9)", pane: "own" },
  { key: "ATR", label: "ATR (14)", pane: "own" },
  { key: "OBV", label: "On-balance volume", pane: "own" },
];

/** Price change over a look-back window, from daily candles (for the Overview's performance row). */
export function performance(daily: Candle[], ltp: number | null): { label: string; pct: number | null }[] {
  const last = ltp ?? daily[daily.length - 1]?.close ?? null;
  const windows: [string, number][] = [
    ["1 week", 7],
    ["1 month", 30],
    ["3 months", 91],
    ["6 months", 182],
    ["1 year", 365],
    ["3 years", 1095],
    ["5 years", 1826],
  ];
  const end = daily[daily.length - 1]?.time ?? Date.now();
  return windows.map(([label, days]) => {
    const cutoff = end - days * 86_400_000;
    if (!daily.length || daily[0].time > cutoff + 5 * 86_400_000 || last === null) return { label, pct: null };
    let base = daily[0];
    for (const k of daily) {
      if (k.time > cutoff) break;
      base = k;
    }
    return { label, pct: base.close ? ((last - base.close) / base.close) * 100 : null };
  });
}
