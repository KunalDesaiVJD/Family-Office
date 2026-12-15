"use client";

import { read } from "@/lib/read/readClient";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { setLiveTrading } from "@/app/(app)/broker-hub/trade/actions";
import {
  addHoldingsToWatchlist,
  addToWatchlist,
  createWatchlist,
  deleteWatchlist,
  removeFromWatchlist,
  renameWatchlist,
  type ChartSnapshot,
  type TerminalSnapshot,
} from "@/app/(app)/broker-hub/trade/marketActions";
import { OrderTicket, type TicketPreset } from "@/components/trading/OrderTicket";
import { Icon } from "@/components/icons";
import { Portal } from "@/components/ui/Portal";
import { useLive } from "@/lib/live/LiveProvider";
import { CANDLE_INTERVALS, DEFAULT_INTERVAL, INDEX_INSTRUMENTS, quoteKey, type Candle } from "@/lib/market/marketData";
import { applyTick, type LiveTick } from "@/lib/market/smartStream";
import type { QuoteView } from "@/server/data/market";
import type { InstrumentOption } from "@/server/data/trading";
import { CandleChart } from "./CandleChart";
import { FlashPrice } from "./FlashPrice";
import { pct, price, signed, tone } from "./format";
import { InstrumentHeader } from "./InstrumentHeader";
import { OrderSheet } from "./OrderSheet";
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

const fromInstrument = (i: InstrumentOption): Selected => ({
  exchange: i.exchange,
  token: i.token,
  symbol: i.symbol.replace(/-EQ$/, ""),
  name: i.name,
  instrument: i,
});

/** Keep the last candle moving with the live price between candle refreshes. */
function withLive(candles: Candle[], quote: QuoteView | undefined): Candle[] {
  if (!candles.length || !quote?.ltp || !quote.feedTime) return candles;
  const last = candles[candles.length - 1];
  if (Date.parse(quote.feedTime) < last.time) return candles;
  const live = {
    ...last,
    close: quote.ltp,
    high: Math.max(last.high, quote.ltp),
    low: Math.min(last.low, quote.ltp),
  };
  return [...candles.slice(0, -1), live];
}

type Ticks = Map<string, LiveTick>;

/** Apply the newest tick to a quote, unless the quote is already newer. */
function patch<Q extends QuoteView>(q: Q, ticks: Ticks): Q {
  const t = ticks.get(q.key);
  if (!t) return q;
  if (q.feedTime && Date.parse(q.feedTime) > t.t) return q;
  return applyTick(q, t);
}

/** Bring a terminal snapshot up to the latest ticks. */
function patchSnapshot(s: TerminalSnapshot, ticks: Ticks): TerminalSnapshot {
  if (ticks.size === 0) return s;
  return {
    ...s,
    indices: s.indices.map((q) => patch(q, ticks)),
    watchlist: s.watchlist.map((q) => patch(q, ticks)),
    holdings: s.holdings.map((h) => {
      const t = ticks.get(h.key) ?? ticks.get(quoteKey(h.exchange, h.token));
      if (!t || !(t.l > 0)) return h;
      const current = h.quantity * t.l;
      const prevClose = t.pc && t.pc > 0 ? t.pc : 0;
      const dayPnl = prevClose ? h.quantity * (t.l - prevClose) : h.dayPnl;
      return {
        ...h,
        ltp: t.l,
        current,
        pnl: current - h.invested,
        pnlPct: h.invested ? ((current - h.invested) / h.invested) * 100 : 0,
        dayPnl,
        dayPct: prevClose ? ((t.l - prevClose) / prevClose) * 100 : h.dayPct,
      };
    }),
    quotesUpdatedAt: new Date().toISOString(),
  };
}

/** Desktop terminal from 1024 px up; the phone app layout below that. */
const DESKTOP_QUERY = "(min-width: 1024px)";
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(DESKTOP_QUERY);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

function usePoll(fn: () => Promise<void>, ms: number, deps: unknown[]) {
  const saved = useRef(fn);
  saved.current = fn;
  const gap = useRef(ms);
  gap.current = ms;
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      if (document.visibilityState === "visible") await saved.current().catch(() => undefined);
      if (!stop) timer = setTimeout(tick, gap.current);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

const ACTIVE_LIST_KEY = "fwos.watchlist.active";

export function TradeTerminal({
  initial,
  userId,
  isAdmin,
  focus = null,
}: {
  initial: TerminalSnapshot;
  userId: string;
  isAdmin: boolean;
  /** A symbol to open first (a search result or link), instead of the watchlist's first row. */
  focus?: InstrumentOption | null;
}) {
  const [snap, setSnap] = useState(initial);
  const first = initial.watchlist[0] ?? null;
  const [selected, setSelected] = useState<Selected>(
    focus
      ? { exchange: focus.exchange, token: focus.token, symbol: focus.symbol, name: focus.name, instrument: focus }
      : first
      ? {
          exchange: first.exchange,
          token: first.token,
          symbol: first.symbol,
          name: first.name,
          instrument: first.instrument,
        }
      : { ...INDEX_INSTRUMENTS[0], instrument: null },
  );
  const [interval, setIntervalKey] = useState(DEFAULT_INTERVAL);
  const [chart, setChart] = useState<ChartSnapshot | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [ticket, setTicket] = useState<{
    preset: TicketPreset;
    n: number;
  } | null>(null);
  const desktop = useIsDesktop();
  // Phone app: the watchlist is one screen, a stock's detail another, and the
  // order ticket slides up as a sheet over it.
  const [phoneDetail, setPhoneDetail] = useState(Boolean(focus));
  const [sheetOpen, setSheetOpen] = useState(false);

  // Live ticks pushed from the office PC (Angel SmartStream), newest per symbol.
  const ticksRef = useRef<Ticks>(new Map());
  const [tickCount, setTickCount] = useState(0);
  const [lastTickAt, setLastTickAt] = useState(0);
  useLive(["ticks"], (e) => {
    if (!e.q?.length) return;
    for (const t of e.q) ticksRef.current.set(t.k, t);
    const ticks = new Map(e.q.map((t) => [t.k, t]));
    setSnap((s) => patchSnapshot(s, ticks));
    setChart((c) => (c ? { ...c, quote: patch(c.quote, ticks) } : c));
    setLastTickAt(Date.now());
    setTickCount((n) => n + 1);
  });

  // Holdings, orders and positions: a full reload every few seconds (and at
  // once when an order changes, via the live channel). Prices come from ticks.
  // Which named watchlist is showing; remembered on this device.
  const listRef = useRef<string | null>(initial.activeWatchlistId);
  const refresh = useCallback(async () => {
    const next = await read("loadTerminal", listRef.current);
    if (next) setSnap(patchSnapshot(next, ticksRef.current));
  }, []);
  const switchList = useCallback(
    async (id: string | null) => {
      listRef.current = id;
      try {
        if (id) localStorage.setItem(ACTIVE_LIST_KEY, id);
      } catch {
        // Private mode: the first list shows next time.
      }
      await refresh();
    },
    [refresh],
  );
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(ACTIVE_LIST_KEY);
    } catch {
      saved = null;
    }
    if (saved && saved !== listRef.current && initial.watchlists.some((l) => l.id === saved)) void switchList(saved);
  }, [initial.watchlists, switchList]);
  usePoll(refresh, 4000, []);
  useLive(["orders", "trades", "holdings", "positions", "funds"], () => void refresh());

  const selKey = quoteKey(selected.exchange, selected.token);
  const fetchedRef = useRef<string | null>(null);
  useEffect(() => {
    fetchedRef.current = null;
    setCandles([]);
    setChart(null);
  }, [selKey, interval]);
  usePoll(
    async () => {
      const next = await read("loadChart", selected.exchange, selected.token, interval, selected.symbol, selected.name, fetchedRef.current);
      if (!next) return;
      if (next.candles) {
        setCandles(next.candles);
        fetchedRef.current = next.fetchedAt;
      }
      setChart({ ...next, quote: patch(next.quote, ticksRef.current) });
    },
    // Candles refresh from the office PC; the price itself moves with each tick.
    lastTickAt && Date.now() - lastTickAt < 10_000 ? 3000 : 1000,
    [selKey, interval],
  );

  const quote = chart?.quote;
  const shownCandles = useMemo(() => withLive(candles, quote), [candles, quote]);
  const openTicket = (instrument: InstrumentOption, side: "BUY" | "SELL", ltp?: number | null, quantity?: number) => {
    setTicket((t) => ({
      preset: {
        instrument,
        side,
        price: ltp ?? undefined,
        quantity: side === "SELL" ? quantity : undefined,
      },
      n: (t?.n ?? 0) + 1,
    }));
    setSheetOpen(true);
  };

  const trading = snap.trading;
  const stale = snap.quotesUpdatedAt ? Date.now() - Date.parse(snap.quotesUpdatedAt) > 15_000 : true;
  const streaming = lastTickAt > 0 && Date.now() - lastTickAt < 10_000;
  const feedLabel = quote?.updatedAt
    ? `${streaming ? "Streaming" : "Live"} · ${new Date(quote.feedTime ?? quote.updatedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false })}`
    : "Waiting for prices";
  const feedDot = <span key={tickCount} className={`h-2 w-2 shrink-0 rounded-full ${stale && !streaming ? "bg-slate-400" : "bg-emerald-500 motion-safe:animate-[ping_0.6s_ease-out_1]"}`} />;

  const switchLive = (on: boolean, children: React.ReactNode, className: string) =>
    isAdmin ? (
      <form
        action={async (fd) => {
          await setLiveTrading(fd);
          await refresh();
        }}
      >
        <input type="hidden" name="enabled" value={on ? "on" : "off"} />
        <button type="submit" className={className}>
          {children}
        </button>
      </form>
    ) : null;

  const liveBanner = !trading.liveTrading ? (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <span>
        <b>Live trading is off.</b> Orders cannot be sent to Angel until it is switched on.
      </span>
      {switchLive(true, "Switch on live trading", "h-8 rounded-full bg-amber-500 px-4 text-[13px] font-semibold text-white hover:bg-amber-600")}
    </div>
  ) : null;

  const intervals = (
    <div className="flex gap-0.5 rounded-full bg-slate-900/[0.045] p-0.5">
      {CANDLE_INTERVALS.map((i) => (
        <button
          key={i.key}
          type="button"
          onClick={() => setIntervalKey(i.key)}
          className={`h-7 rounded-full px-3 text-xs font-semibold transition-colors ${interval === i.key ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink"}`}
        >
          {i.label}
        </button>
      ))}
    </div>
  );

  const chartBody = (height: number) =>
    chart?.error && candles.length === 0 ? (
      <div style={{ height }} className="grid place-items-center text-sm text-muted">
        Chart not available: {chart.error}
      </div>
    ) : candles.length === 0 ? (
      <div style={{ height }} className="grid place-items-center text-sm text-muted">
        Loading the chart from Angel…
      </div>
    ) : (
      <CandleChart candles={shownCandles} daily={interval === "ONE_DAY"} lastPrice={quote?.ltp ?? null} height={height} />
    );

  const ticketPreset =
    ticket?.preset ??
    (selected.instrument
      ? {
          instrument: selected.instrument,
          side: "BUY" as const,
          price: quote?.ltp ?? undefined,
        }
      : undefined);
  const ticketKey = ticket ? ticket.n : `sel-${selKey}-${quote?.ltp ? 1 : 0}`;
  const noAccounts = <p className="text-sm text-muted">No Angel account is linked on the office PC yet.</p>;

  const portfolio = (
    <PortfolioTabs
      holdings={snap.holdings}
      positions={snap.positions}
      orders={trading.orders}
      userId={userId}
      onTrade={openTicket}
      onSelect={(i) => {
        setSelected(fromInstrument(i));
        setPhoneDetail(true);
      }}
    />
  );

  const pickWatch = (w: (typeof snap.watchlist)[number]) => {
    setSelected({
      exchange: w.exchange,
      token: w.token,
      symbol: w.symbol,
      name: w.name,
      instrument: w.instrument,
    });
    setPhoneDetail(true);
  };
  const watchlist = (
    <Watchlist
      items={snap.watchlist}
      selectedKey={desktop ? selKey : null}
      hasHoldings={snap.holdings.length > 0}
      phone={!desktop}
      onSelect={pickWatch}
      onTrade={(w, side) => w.instrument && openTicket(w.instrument, side, w.ltp)}
      onAdd={async (o) => {
        const r = await addToWatchlist(snap.activeWatchlistId, o.exchange, o.token);
        if (r.watchlistId) listRef.current = r.watchlistId;
        setSelected(fromInstrument(o));
        await refresh();
        return r.error;
      }}
      onRemove={async (id) => {
        await removeFromWatchlist(id);
        await refresh();
      }}
      onAddHoldings={async () => {
        const r = await addHoldingsToWatchlist(snap.activeWatchlistId);
        if (r.watchlistId) listRef.current = r.watchlistId;
        await refresh();
      }}
      lists={snap.watchlists}
      activeListId={snap.activeWatchlistId}
      onSwitchList={(id) => void switchList(id)}
      onCreateList={async (name) => {
        const r = await createWatchlist(name);
        if (r.id) await switchList(r.id);
        return r.error;
      }}
      onRenameList={async (id, name) => {
        const r = await renameWatchlist(id, name);
        await refresh();
        return r.error;
      }}
      onDeleteList={async (id) => {
        await deleteWatchlist(id);
        await switchList(snap.watchlists.find((l) => l.id !== id)?.id ?? null);
      }}
    />
  );

  const selectIndex = (q: QuoteView) => {
    setSelected({
      exchange: q.exchange,
      token: q.token,
      symbol: q.symbol,
      name: q.name,
      instrument: null,
    });
    setPhoneDetail(true);
  };

  if (!desktop) {
    return (
      <div className="space-y-4">
        {liveBanner}
        <IndexTicker indices={snap.indices} onSelect={selectIndex} />
        <div className="overflow-hidden rounded-xl2 bg-card shadow-card">{watchlist}</div>
        {portfolio}

        {phoneDetail && (
          <Portal>
            <div className="fixed inset-0 z-[45] flex animate-fade-in flex-col bg-surface" role="dialog" aria-label={`${selected.symbol} details`}>
              <div className="fw-glass flex items-center gap-2 border-b border-line px-2 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
                <button type="button" onClick={() => setPhoneDetail(false)} aria-label="Back to watchlist" className="flex h-10 w-10 items-center justify-center rounded-full text-brand-blue">
                  <Icon name="chevronLeft" size={24} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-ink">{selected.symbol}</div>
                  <div className="truncate text-xs text-muted">
                    {selected.exchange} · {selected.name}
                  </div>
                </div>
                <span className="flex items-center gap-1.5 pr-3 text-[11px] text-muted">
                  {feedDot}
                  {streaming ? "Streaming" : "Live"}
                </span>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-32 pt-4">
                <div className="tabular-nums">
                  <div className={`text-[34px] font-semibold leading-10 tracking-[-0.02em] ${tone(quote?.change ?? 0)}`}>
                    <FlashPrice value={quote?.ltp} />
                  </div>
                  <div className={`mt-0.5 text-sm font-medium ${tone(quote?.change ?? 0)}`}>
                    {signed(quote?.change ?? 0)} ({pct(quote?.changePct ?? 0)}) today
                  </div>
                </div>
                <div className="overflow-hidden rounded-xl2 bg-card p-2 shadow-card">
                  <div className="flex justify-center pb-1 pt-1">{intervals}</div>
                  {chartBody(300)}
                </div>
                {quote && (
                  <div className="rounded-xl2 bg-card p-4 shadow-card">
                    <MarketDepthPanel quote={quote} />
                  </div>
                )}
              </div>
              {selected.instrument && (
                <div className="fw-glass absolute inset-x-0 bottom-0 grid grid-cols-2 gap-3 border-t border-line px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
                  <button
                    type="button"
                    onClick={() => openTicket(selected.instrument!, "BUY", quote?.ltp)}
                    className="h-12 rounded-2xl bg-emerald-500 text-[15px] font-semibold text-white active:scale-[0.98]"
                  >
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => openTicket(selected.instrument!, "SELL", quote?.ltp)}
                    className="h-12 rounded-2xl bg-red-500 text-[15px] font-semibold text-white active:scale-[0.98]"
                  >
                    Sell
                  </button>
                </div>
              )}
            </div>
          </Portal>
        )}

        <OrderSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={ticket ? `${ticket.preset.side === "BUY" ? "Buy" : "Sell"} ${ticket.preset.instrument.symbol}` : "Place an order"}>
          {trading.accounts.length === 0 ? noAccounts : <OrderTicket key={ticketKey} accounts={trading.accounts} preset={ticketPreset} compact quote={quote ?? null} />}
        </OrderSheet>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {liveBanner}

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <IndexTicker indices={snap.indices} onSelect={selectIndex} />
        </div>
        <div className="flex items-center gap-3 text-xs text-muted">
          <span className="flex items-center gap-1.5">
            {feedDot}
            {feedLabel}
          </span>
          {trading.liveTrading && (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live trading on
              </span>
              {switchLive(false, "Switch off", "font-medium text-muted underline-offset-2 hover:text-ink hover:underline")}
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)_340px] lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="h-[calc(100dvh-16rem)] min-h-[600px] overflow-hidden rounded-xl2 bg-card shadow-card">{watchlist}</div>

        <div className="flex h-[calc(100dvh-16rem)] min-h-[600px] min-w-0 flex-col overflow-hidden rounded-xl2 bg-card shadow-card">
          <InstrumentHeader
            symbol={selected.symbol}
            exchange={selected.exchange}
            name={selected.name}
            quote={quote ?? null}
            onTrade={selected.instrument ? (side) => openTicket(selected.instrument!, side, quote?.ltp) : undefined}
          />
          <div className="flex items-center justify-between gap-2 px-5 pt-3">{intervals}</div>
          <ChartFill render={chartBody} />
        </div>

        <div className="space-y-4 lg:col-span-2 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0 xl:col-span-1 xl:block xl:h-[calc(100dvh-16rem)] xl:min-h-[600px] xl:space-y-4 xl:overflow-y-auto">
          <div className="rounded-xl2 bg-card p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">{ticket ? `${ticket.preset.side === "BUY" ? "Buy" : "Sell"} ${ticket.preset.instrument.symbol}` : "Order ticket"}</h3>
              {ticket && (
                <button type="button" onClick={() => setTicket(null)} className="text-xs text-muted hover:text-ink">
                  Clear
                </button>
              )}
            </div>
            {trading.accounts.length === 0 ? noAccounts : <OrderTicket key={ticketKey} accounts={trading.accounts} preset={ticketPreset} compact quote={quote ?? null} />}
          </div>
          {quote && (
            <div className="rounded-xl2 bg-card p-4 shadow-card">
              <MarketDepthPanel quote={quote} />
            </div>
          )}
        </div>
      </div>

      {portfolio}
    </div>
  );
}

/** Gives the chart the full height left in its card. */
function ChartFill({ render }: { render: (height: number) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(420);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setH(Math.max(260, Math.floor(e.contentRect.height))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="min-h-0 flex-1 px-3 pb-3 pt-2">
      {render(h)}
    </div>
  );
}
