"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { setLiveTrading } from "@/app/(app)/broker-hub/trade/actions";
import {
  addHoldingsToWatchlist,
  addToWatchlist,
  loadChart,
  loadTerminal,
  removeFromWatchlist,
  type ChartSnapshot,
  type TerminalSnapshot,
} from "@/app/(app)/broker-hub/trade/marketActions";
import { OrderTicket, type TicketPreset } from "@/components/trading/OrderTicket";
import { CANDLE_INTERVALS, DEFAULT_INTERVAL, INDEX_INSTRUMENTS, quoteKey, type Candle } from "@/lib/market/marketData";
import type { QuoteView } from "@/server/data/market";
import type { InstrumentOption } from "@/server/data/trading";
import { CandleChart } from "./CandleChart";
import { pct, price, signed, tone } from "./format";
import { IndexTicker } from "./IndexTicker";
import { MarketDepthPanel } from "./MarketDepthPanel";
import { PortfolioTabs } from "./PortfolioTabs";
import { Watchlist } from "./Watchlist";

interface Selected {
  exchange: string;
  token: string;
  symbol: string;
  name: string;
  instrument: InstrumentOption | null;
}

const fromInstrument = (i: InstrumentOption): Selected => ({ exchange: i.exchange, token: i.token, symbol: i.symbol.replace(/-EQ$/, ""), name: i.name, instrument: i });

/** Keep the last candle moving with the live price between candle refreshes. */
function withLive(candles: Candle[], quote: QuoteView | undefined): Candle[] {
  if (!candles.length || !quote?.ltp || !quote.feedTime) return candles;
  const last = candles[candles.length - 1];
  if (Date.parse(quote.feedTime) < last.time) return candles;
  const live = { ...last, close: quote.ltp, high: Math.max(last.high, quote.ltp), low: Math.min(last.low, quote.ltp) };
  return [...candles.slice(0, -1), live];
}

function usePoll(fn: () => Promise<void>, ms: number, deps: unknown[]) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") await saved.current().catch(() => undefined);
      if (!stop) timer = setTimeout(tick, ms);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function TradeTerminal({ initial, userId, isAdmin }: { initial: TerminalSnapshot; userId: string; isAdmin: boolean }) {
  const [snap, setSnap] = useState(initial);
  const first = initial.watchlist[0] ?? null;
  const [selected, setSelected] = useState<Selected>(
    first
      ? { exchange: first.exchange, token: first.token, symbol: first.symbol, name: first.name, instrument: first.instrument }
      : { ...INDEX_INSTRUMENTS[0], instrument: null },
  );
  const [interval, setIntervalKey] = useState(DEFAULT_INTERVAL);
  const [chart, setChart] = useState<ChartSnapshot | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [ticket, setTicket] = useState<{ preset: TicketPreset; n: number } | null>(null);

  const refresh = useCallback(async () => {
    const next = await loadTerminal();
    if (next) setSnap(next);
  }, []);
  usePoll(refresh, 2000, []);

  const selKey = quoteKey(selected.exchange, selected.token);
  const fetchedRef = useRef<string | null>(null);
  useEffect(() => {
    fetchedRef.current = null;
    setCandles([]);
    setChart(null);
  }, [selKey, interval]);
  usePoll(
    async () => {
      const next = await loadChart(selected.exchange, selected.token, interval, selected.symbol, selected.name, fetchedRef.current);
      if (!next) return;
      if (next.candles) {
        setCandles(next.candles);
        fetchedRef.current = next.fetchedAt;
      }
      setChart(next);
    },
    1000,
    [selKey, interval],
  );

  const quote = chart?.quote;
  const shownCandles = useMemo(() => withLive(candles, quote), [candles, quote]);
  const openTicket = (instrument: InstrumentOption, side: "BUY" | "SELL", ltp?: number | null, quantity?: number) =>
    setTicket((t) => ({ preset: { instrument, side, price: ltp ?? undefined, quantity: side === "SELL" ? quantity : undefined }, n: (t?.n ?? 0) + 1 }));

  const trading = snap.trading;
  const stale = snap.quotesUpdatedAt ? Date.now() - Date.parse(snap.quotesUpdatedAt) > 15_000 : true;

  return (
    <div className="space-y-4">
      {!trading.liveTrading && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
          <span>
            <b>Live trading is off.</b> Orders cannot be sent to Angel until it is switched on.
          </span>
          {isAdmin && (
            <form action={async (fd) => { await setLiveTrading(fd); await refresh(); }}>
              <input type="hidden" name="enabled" value="on" />
              <button type="submit" className="h-9 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white hover:bg-amber-600">Switch on live trading</button>
            </form>
          )}
        </div>
      )}

      {trading.liveTrading && (
        <div className="flex items-center justify-end gap-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Live trading on
          </span>
          {isAdmin && (
            <form action={async (fd) => { await setLiveTrading(fd); await refresh(); }}>
              <input type="hidden" name="enabled" value="off" />
              <button type="submit" className="font-medium text-muted underline-offset-2 hover:text-ink hover:underline">Switch off</button>
            </form>
          )}
        </div>
      )}

      <IndexTicker indices={snap.indices} onSelect={(q) => setSelected({ exchange: q.exchange, token: q.token, symbol: q.symbol, name: q.name, instrument: null })} />

      <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)_340px]">
        <div className="h-[640px]">
          <Watchlist
            items={snap.watchlist}
            selectedKey={selKey}
            hasHoldings={snap.holdings.length > 0}
            onSelect={(w) => setSelected({ exchange: w.exchange, token: w.token, symbol: w.symbol, name: w.name, instrument: w.instrument })}
            onTrade={(w, side) => w.instrument && openTicket(w.instrument, side, w.ltp)}
            onAdd={async (o) => {
              await addToWatchlist(o.exchange, o.token);
              setSelected(fromInstrument(o));
              await refresh();
            }}
            onRemove={async (id) => {
              await removeFromWatchlist(id);
              await refresh();
            }}
            onAddHoldings={async () => {
              await addHoldingsToWatchlist();
              await refresh();
            }}
          />
        </div>

        <div className="flex h-[640px] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-semibold text-ink">{selected.symbol}</h2>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-muted">{selected.exchange}</span>
              </div>
              <div className="text-sm text-muted">{selected.name}</div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right tabular-nums">
                <div className={`text-2xl font-semibold ${tone(quote?.change ?? 0)}`}>{price(quote?.ltp)}</div>
                <div className={`text-sm ${tone(quote?.change ?? 0)}`}>
                  {signed(quote?.change ?? 0)} ({pct(quote?.changePct ?? 0)})
                </div>
              </div>
              {selected.instrument && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => openTicket(selected.instrument!, "BUY", quote?.ltp)} className="h-10 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-white hover:bg-emerald-600">Buy</button>
                  <button type="button" onClick={() => openTicket(selected.instrument!, "SELL", quote?.ltp)} className="h-10 rounded-xl bg-red-500 px-5 text-sm font-semibold text-white hover:bg-red-600">Sell</button>
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 px-5 pt-3">
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
              {CANDLE_INTERVALS.map((i) => (
                <button
                  key={i.key}
                  type="button"
                  onClick={() => setIntervalKey(i.key)}
                  className={`h-7 rounded-xl px-3 text-xs font-semibold ${interval === i.key ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink"}`}
                >
                  {i.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-xs text-muted">
              <span className={`h-2 w-2 rounded-full ${stale ? "bg-slate-300" : "animate-pulse bg-emerald-500"}`} />
              {quote?.updatedAt ? `Live · ${new Date(quote.updatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}` : "Waiting for prices from the office PC"}
            </div>
          </div>
          <div className="min-h-0 flex-1 px-3 pb-3 pt-2">
            {chart?.error && candles.length === 0 ? (
              <div className="grid h-full place-items-center text-sm text-muted">Chart not available: {chart.error}</div>
            ) : candles.length === 0 ? (
              <div className="grid h-full place-items-center text-sm text-muted">Loading the chart from Angel…</div>
            ) : (
              <CandleChart candles={shownCandles} daily={interval === "ONE_DAY"} lastPrice={quote?.ltp ?? null} height={500} />
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">{ticket ? `${ticket.preset.side === "BUY" ? "Buy" : "Sell"} ${ticket.preset.instrument.symbol}` : "Place an order"}</h3>
              {ticket && (
                <button type="button" onClick={() => setTicket(null)} className="text-xs text-muted hover:text-ink">Clear</button>
              )}
            </div>
            {trading.accounts.length === 0 ? (
              <p className="text-sm text-muted">No Angel account is linked on the office PC yet.</p>
            ) : (
              <OrderTicket key={ticket ? ticket.n : `sel-${selKey}-${quote?.ltp ? 1 : 0}`} accounts={trading.accounts} preset={ticket?.preset ?? (selected.instrument ? { instrument: selected.instrument, side: "BUY", price: quote?.ltp ?? undefined } : undefined)} compact />
            )}
          </div>
          {quote && (
            <div className="rounded-2xl border border-line bg-white p-4 shadow-sm">
              <MarketDepthPanel quote={quote} />
            </div>
          )}
        </div>
      </div>

      <PortfolioTabs
        holdings={snap.holdings}
        positions={snap.positions}
        orders={trading.orders}
        userId={userId}
        onTrade={openTicket}
        onSelect={(i) => setSelected(fromInstrument(i))}
      />
    </div>
  );
}
