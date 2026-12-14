// Option chain maths shared by the portal and the office PC: joins Angel's
// option Greeks and live quotes into one row per strike, and works out the
// at-the-money strike, put-call ratio and max pain. Plain module, no I/O.

export type OptionSide = "CE" | "PE";

/** One option contract from Angel's instrument list. */
export interface ChainContract {
  exchange: string;
  token: string;
  symbol: string;
  strike: number;
  type: OptionSide;
  lotSize: number;
  tickSize: number;
}

/** A row of Angel's optionGreek reply, already parsed to numbers. */
export interface GreekRow {
  strike: number;
  type: OptionSide;
  delta: number;
  gamma: number;
  theta: number;
  vega: number;
  iv: number;
}

/** The parts of Angel's FULL quote the chain uses. */
export interface QuoteRow {
  token: string;
  ltp: number;
  change: number;
  changePct: number;
  oi: number;
  volume: number;
  bid: number;
  ask: number;
}

export interface ChainLeg extends ChainContract {
  ltp: number;
  change: number;
  changePct: number;
  oi: number;
  volume: number;
  bid: number;
  ask: number;
  iv: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
}

export interface ChainRow {
  strike: number;
  call: ChainLeg | null;
  put: ChainLeg | null;
}

export interface ChainSummary {
  atmStrike: number | null;
  totalCallOi: number;
  totalPutOi: number;
  /** Put OI / call OI across the strikes shown; null when there is no call OI. */
  pcr: number | null;
  /** Strike at which option buyers, in total, would be paid the least at expiry. */
  maxPain: number | null;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Angel writes expiries as "26DEC2026". Returns epoch ms (UTC midnight) or NaN. */
export function parseAngelExpiry(text: string): number {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(text.trim().toUpperCase());
  if (!m) return NaN;
  const month = MONTHS.indexOf(m[2]);
  if (month < 0) return NaN;
  return Date.UTC(Number(m[3]), month, Number(m[1]));
}

/** Expiries from today on, nearest first. */
export function upcomingExpiries(expiries: readonly string[], now = Date.now()): string[] {
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  return Array.from(new Set(expiries))
    .map((e) => ({ e, t: parseAngelExpiry(e) }))
    .filter((x) => Number.isFinite(x.t) && x.t >= today)
    .sort((a, b) => a.t - b.t)
    .map((x) => x.e);
}

/** The `count` strikes on each side of the spot, plus the nearest one. */
export function strikesAround(strikes: readonly number[], spot: number, count: number): number[] {
  const sorted = Array.from(new Set(strikes)).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  if (!Number.isFinite(spot) || spot <= 0) {
    const mid = Math.floor(sorted.length / 2);
    return sorted.slice(Math.max(0, mid - count), mid + count + 1);
  }
  let nearest = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (Math.abs(sorted[i] - spot) < Math.abs(sorted[nearest] - spot)) nearest = i;
  }
  return sorted.slice(Math.max(0, nearest - count), nearest + count + 1);
}

const key = (strike: number, type: OptionSide) => `${strike.toFixed(2)}|${type}`;

/** One row per strike, calls on the left and puts on the right, lowest strike first. */
export function buildChain(
  contracts: readonly ChainContract[],
  quotes: readonly QuoteRow[],
  greeks: readonly GreekRow[],
): ChainRow[] {
  const quoteBy = new Map(quotes.map((q) => [q.token, q]));
  const greekBy = new Map(greeks.map((g) => [key(g.strike, g.type), g]));
  const rows = new Map<number, ChainRow>();
  for (const c of contracts) {
    const q = quoteBy.get(c.token);
    const g = greekBy.get(key(c.strike, c.type));
    const leg: ChainLeg = {
      ...c,
      ltp: q?.ltp ?? 0,
      change: q?.change ?? 0,
      changePct: q?.changePct ?? 0,
      oi: q?.oi ?? 0,
      volume: q?.volume ?? 0,
      bid: q?.bid ?? 0,
      ask: q?.ask ?? 0,
      iv: g ? g.iv : null,
      delta: g ? g.delta : null,
      gamma: g ? g.gamma : null,
      theta: g ? g.theta : null,
      vega: g ? g.vega : null,
    };
    const row = rows.get(c.strike) ?? { strike: c.strike, call: null, put: null };
    if (c.type === "CE") row.call = leg;
    else row.put = leg;
    rows.set(c.strike, row);
  }
  return Array.from(rows.values()).sort((a, b) => a.strike - b.strike);
}

/** Total paid to option holders at expiry if the underlying settles at `settle`. */
function payoutAt(rows: readonly ChainRow[], settle: number): number {
  let total = 0;
  for (const r of rows) {
    if (r.call) total += Math.max(0, settle - r.strike) * r.call.oi;
    if (r.put) total += Math.max(0, r.strike - settle) * r.put.oi;
  }
  return total;
}

export function summariseChain(rows: readonly ChainRow[], spot: number): ChainSummary {
  const totalCallOi = rows.reduce((s, r) => s + (r.call?.oi ?? 0), 0);
  const totalPutOi = rows.reduce((s, r) => s + (r.put?.oi ?? 0), 0);
  let atmStrike: number | null = null;
  if (rows.length && Number.isFinite(spot) && spot > 0) {
    atmStrike = rows.reduce((best, r) => (Math.abs(r.strike - spot) < Math.abs(best - spot) ? r.strike : best), rows[0].strike);
  }
  let maxPain: number | null = null;
  if (totalCallOi + totalPutOi > 0) {
    let least = Infinity;
    for (const r of rows) {
      const p = payoutAt(rows, r.strike);
      if (p < least) {
        least = p;
        maxPain = r.strike;
      }
    }
  }
  return {
    atmStrike,
    totalCallOi,
    totalPutOi,
    pcr: totalCallOi > 0 ? totalPutOi / totalCallOi : null,
    maxPain,
  };
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Parse Angel's optionGreek rows (strings) into GreekRow. */
export function parseGreeks(rows: readonly Record<string, unknown>[]): GreekRow[] {
  return rows
    .map((r) => ({
      strike: n(r.strikePrice),
      type: String(r.optionType).toUpperCase() as OptionSide,
      delta: n(r.delta),
      gamma: n(r.gamma),
      theta: n(r.theta),
      vega: n(r.vega),
      iv: n(r.impliedVolatility),
    }))
    .filter((g) => g.strike > 0 && (g.type === "CE" || g.type === "PE"));
}

/** Parse Angel's FULL quote rows ("fetched") into QuoteRow. */
export function parseQuotes(rows: readonly Record<string, unknown>[]): QuoteRow[] {
  return rows.map((r) => {
    const depth = (r.depth ?? {}) as { buy?: Record<string, unknown>[]; sell?: Record<string, unknown>[] };
    return {
      token: String(r.symbolToken ?? r.symboltoken ?? ""),
      ltp: n(r.ltp),
      change: n(r.netChange),
      changePct: n(r.percentChange),
      oi: n(r.opnInterest),
      volume: n(r.tradeVolume),
      bid: n(depth.buy?.[0]?.price),
      ask: n(depth.sell?.[0]?.price),
    };
  });
}
