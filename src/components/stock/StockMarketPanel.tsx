"use client";

import { read } from "@/lib/read/readClient";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { addToWatchlist, type ChartSnapshot } from "@/app/(app)/broker-hub/trade/marketActions";
import { CandleChart } from "@/components/trading/terminal/CandleChart";
import { ROUTES } from "@/config/routes";
import { FlashPrice } from "@/components/trading/terminal/FlashPrice";
import { MarketDepthPanel } from "@/components/trading/terminal/MarketDepthPanel";
import { pct, signed, tone } from "@/components/trading/terminal/format";
import { useLive } from "@/lib/live/LiveProvider";
import { CANDLE_INTERVALS, quoteKey, type Candle } from "@/lib/market/marketData";
import { applyTick } from "@/lib/market/smartStream";
import type { InstrumentOption } from "@/server/data/trading";

/** Ask the order card on this page to open for Buy or Sell. */
export const STOCK_TRADE_EVENT = "fw:stock-trade";

interface Props {
  instrument: InstrumentOption;
  base: string;
}

/**
 * Top of the Stock page: live price, chart with ranges, market depth and the
 * day's figures, with Buy, Sell and Watch. Prices come from the office PC's
 * Angel feed; nothing here talks to Angel directly.
 */
export function StockMarketPanel({ instrument, base }: Props) {
  const [interval, setRange] = useState("ONE_DAY");
  const [chart, setChart] = useState<ChartSnapshot | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [watch, setWatch] = useState<"idle" | "added" | string>("idle");
  const fetched = useRef<string | null>(null);
  const key = quoteKey(instrument.exchange, instrument.token);

  useEffect(() => {
    fetched.current = null;
    setCandles([]);
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") {
        const next = await read("loadChart", instrument.exchange, instrument.token, interval, instrument.symbol, instrument.name, fetched.current).catch(() => null);
        if (next && !stop) {
          if (next.candles) {
            setCandles(next.candles);
            fetched.current = next.fetchedAt;
          }
          setChart(next);
        }
      }
      if (!stop) timer = setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [instrument, interval]);

  // Ticks streamed from the office PC move the price between refreshes.
  useLive(["ticks"], (e) => {
    const t = e.q?.find((x) => x.k === key);
    if (t) setChart((c) => (c ? { ...c, quote: applyTick(c.quote, t) } : c));
  });

  const quote = chart?.quote ?? null;
  const shown = useMemo(() => {
    if (!candles.length || !quote?.ltp) return candles;
    const last = candles[candles.length - 1];
    if (!quote.feedTime || Date.parse(quote.feedTime) < last.time) return candles;
    return [...candles.slice(0, -1), { ...last, close: quote.ltp, high: Math.max(last.high, quote.ltp), low: Math.min(last.low, quote.ltp) }];
  }, [candles, quote]);

  const trade = (side: "BUY" | "SELL") => window.dispatchEvent(new CustomEvent(STOCK_TRADE_EVENT, { detail: { side } }));
  const live = quote?.feedTime ? Date.now() - Date.parse(quote.feedTime) < 60_000 : false;
  const hasPrice = Boolean(quote && (quote.ltp ?? 0) > 0);

  return (
    <section className="overflow-hidden rounded-xl2 bg-card shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[13px] text-muted">
            <span className="rounded-md bg-slate-900/[0.05] px-1.5 py-0.5 text-[11px] font-semibold dark:bg-white/[0.06]">{instrument.exchange}</span>
            <span className="truncate">{instrument.name && instrument.name !== base ? instrument.name : instrument.symbol}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
            {hasPrice ? (
              <>
                <span className={`text-[30px] font-semibold leading-9 tracking-[-0.02em] ${tone(quote!.change)}`}>
                  <FlashPrice value={quote!.ltp} />
                </span>
                <span className={`text-[14px] font-medium ${tone(quote!.change)}`}>
                  {signed(quote!.change)} ({pct(quote!.changePct)}) today
                </span>
              </>
            ) : (
              <span className="text-[15px] text-muted">Waiting for the price from the office PC</span>
            )}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted">
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-500" : "bg-slate-400"}`} />
            {quote?.feedTime
              ? `${live ? "Live" : "Last price"} · ${new Date(quote.feedTime).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })}`
              : "No tick yet"}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={watch === "added"}
            onClick={async () => {
              const r = await addToWatchlist(null, instrument.exchange, instrument.token);
              setWatch(r.error ?? "added");
            }}
            className="h-10 rounded-full bg-raised px-4 text-sm font-medium text-ink transition hover:bg-slate-900/[0.06] disabled:opacity-70 dark:hover:bg-white/[0.08]"
          >
            {watch === "added" ? "On your watchlist" : "Add to watchlist"}
          </button>
          <Link
            href={`${ROUTES.alerts}?x=${encodeURIComponent(instrument.exchange)}&t=${encodeURIComponent(instrument.token)}`}
            className="flex h-10 items-center rounded-full bg-raised px-4 text-sm font-medium text-ink transition hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08]"
          >
            Set alert
          </Link>
          <button type="button" onClick={() => trade("BUY")} className="h-10 rounded-full bg-emerald-600 px-6 text-sm font-semibold text-white shadow-button transition hover:bg-emerald-700 active:scale-[0.97]">
            Buy
          </button>
          <button type="button" onClick={() => trade("SELL")} className="h-10 rounded-full bg-red-600 px-6 text-sm font-semibold text-white shadow-button transition hover:bg-red-700 active:scale-[0.97]">
            Sell
          </button>
        </div>
        {watch !== "idle" && watch !== "added" && <p className="w-full text-xs text-down">{watch}</p>}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 border-line p-3 sm:p-4 lg:border-r">
          <div className="mb-2 flex gap-0.5 self-start rounded-full bg-slate-900/[0.045] p-0.5 dark:bg-white/[0.05]" role="tablist" aria-label="Chart range">
            {CANDLE_INTERVALS.map((i) => (
              <button
                key={i.key}
                type="button"
                role="tab"
                aria-selected={interval === i.key}
                onClick={() => setRange(i.key)}
                className={`h-7 rounded-full px-3 text-xs font-semibold transition-colors ${interval === i.key ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink"}`}
              >
                {i.label}
              </button>
            ))}
          </div>
          {chart?.error && candles.length === 0 ? (
            <div className="grid h-[300px] place-items-center text-sm text-muted">{chart.error}</div>
          ) : shown.length === 0 ? (
            <div className="grid h-[300px] place-items-center text-sm text-muted">Loading the chart from the office PC…</div>
          ) : (
            <CandleChart candles={shown} daily={interval === "ONE_DAY"} lastPrice={quote?.ltp ?? null} height={320} />
          )}
        </div>
        <div className="p-4 sm:p-5">
          {quote ? <MarketDepthPanel quote={quote} /> : <div className="text-sm text-muted">Market depth appears with the first price.</div>}
        </div>
      </div>
    </section>
  );
}
