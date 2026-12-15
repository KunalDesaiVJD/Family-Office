"use client";

import { read } from "@/lib/read/readClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { addToWatchlist, type ChartSnapshot } from "@/app/(app)/broker-hub/trade/marketActions";
import {
  loadResearch,
  openStockWindow,
  saveChartLayout,
  type ResearchData,
  type StockRef,
  type StockWindowData,
} from "@/app/(app)/broker-hub/stock/windowActions";
import { pct, price, signed, tone } from "@/components/trading/terminal/format";
import { FlashPrice } from "@/components/trading/terminal/FlashPrice";
import { useLive } from "@/lib/live/LiveProvider";
import { INDICATORS, toWeekly, type IndicatorKey } from "@/lib/market/indicators";
import { quoteKey, type Candle } from "@/lib/market/marketData";
import { applyTick } from "@/lib/market/smartStream";
import type { QuoteView } from "@/server/data/market";
import { StockChart, type ChartMarker, type ChartTool, type Drawing } from "./StockChart";
import { FamilyTab, FundamentalsTab, NewsTab, OrdersTab, OverviewTab } from "./StockTabs";
import { ActionPanel, type PanelState } from "./StockPanels";
import type { OpenOptions, StockTab } from "./StockWindowProvider";

const TABS: { key: StockTab; label: string }[] = [
  { key: "chart", label: "Chart" },
  { key: "overview", label: "Overview" },
  { key: "fundamentals", label: "Fundamentals" },
  { key: "family", label: "Family holding" },
  { key: "news", label: "News & events" },
  { key: "orders", label: "Orders" },
];

const INTERVALS: { key: string; label: string }[] = [
  { key: "ONE_MINUTE", label: "1m" },
  { key: "FIVE_MINUTE", label: "5m" },
  { key: "FIFTEEN_MINUTE", label: "15m" },
  { key: "THIRTY_MINUTE", label: "30m" },
  { key: "ONE_HOUR", label: "1h" },
  { key: "ONE_DAY", label: "1D" },
  { key: "ONE_WEEK", label: "1W" },
];

const DEFAULT_INDICATORS: IndicatorKey[] = ["SMA20", "SMA50"];
const OPEN_STATUSES = new Set(["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"]);

/** Keep the last candle moving with the live price. */
function withLive(candles: Candle[], quote: QuoteView | null): Candle[] {
  if (!candles.length || !quote?.ltp || !quote.feedTime) return candles;
  const last = candles[candles.length - 1];
  if (Date.parse(quote.feedTime) < last.time) return candles;
  return [...candles.slice(0, -1), { ...last, close: quote.ltp, high: Math.max(last.high, quote.ltp), low: Math.min(last.low, quote.ltp) }];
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

/**
 * The stock window: live price and Buy / Sell in the header, then Chart,
 * Overview, Fundamentals, Family holding, News & events and Orders tabs.
 * Order, GTT, depth, alert, quantity breakup, dividends and tax panels slide
 * in on the right (full screen on a phone).
 */
export function StockWindow({
  stock,
  options,
  onClose,
}: {
  stock: StockRef;
  options: OpenOptions;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<StockTab>(options.tab ?? "chart");
  const [data, setData] = useState<StockWindowData | null>(null);
  const [failed, setFailed] = useState(false);
  const [quote, setQuote] = useState<QuoteView | null>(null);
  const [interval, setIntervalKey] = useState("FIVE_MINUTE");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartError, setChartError] = useState<string | null>(null);
  const [daily, setDaily] = useState<Candle[]>([]);
  const [research, setResearch] = useState<ResearchData | null>(null);
  const [indicators, setIndicators] = useState<IndicatorKey[]>(DEFAULT_INDICATORS);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [tool, setTool] = useState<ChartTool>("none");
  const [panel, setPanel] = useState<PanelState | null>(
    options.side ? { kind: "order", side: options.side } : options.panel ? ({ kind: options.panel } as PanelState) : null,
  );
  const [menu, setMenu] = useState<"indicators" | null>(null);
  const [starred, setStarred] = useState<"" | "added" | string>("");
  const [qty, setQty] = useState(1);

  // Close on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (panel ? setPanel(null) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, panel]);

  const reload = useCallback(async () => {
    const d = await openStockWindow(stock).catch(() => null);
    if (!d) return setFailed(true);
    setData(d);
    if (d.layout) {
      setIndicators((d.layout.indicators as IndicatorKey[]).filter((k) => INDICATORS.some((i) => i.key === k)));
      setDrawings(Array.isArray(d.layout.drawings) ? (d.layout.drawings as Drawing[]) : []);
    }
  }, [stock]);
  useEffect(() => void reload(), [reload]);
  useLive(["orders", "trades", "holdings"], () => void reload());

  const inst = data?.instrument ?? null;
  const exchange = inst?.exchange ?? stock.exchange ?? "NSE";
  const token = inst?.token ?? stock.token ?? "";
  const symbol = inst ? inst.symbol.replace(/-(EQ|BE)$/, "") : stock.symbol;
  const name = inst?.name ?? stock.name ?? "";
  const key = token ? quoteKey(exchange, token) : "";

  // Price ticks from the office PC.
  useLive(["ticks"], (e) => {
    if (!key || !e.q?.length) return;
    const t = e.q.find((x) => x.k === key);
    if (t) setQuote((q) => (q && (!q.feedTime || Date.parse(q.feedTime) <= t.t) ? applyTick(q, t) : q));
  });

  // Candles: the chosen interval (weekly is built from daily), refreshed while open.
  const fetchedRef = useRef<string | null>(null);
  const apiInterval = interval === "ONE_WEEK" ? "ONE_DAY" : interval;
  useEffect(() => {
    fetchedRef.current = null;
    setCandles([]);
    setChartError(null);
  }, [token, apiInterval]);
  usePoll(
    async () => {
      if (!token) return;
      const next: ChartSnapshot | null = await read("loadChart", exchange, token, apiInterval, symbol, name, fetchedRef.current);
      if (!next) return;
      setQuote((q) => (q && q.feedTime && next.quote.feedTime && Date.parse(q.feedTime) > Date.parse(next.quote.feedTime) ? q : next.quote));
      if (next.candles) {
        setCandles(next.candles);
        fetchedRef.current = next.fetchedAt;
        if (apiInterval === "ONE_DAY") setDaily(next.candles);
      }
      setChartError(next.error);
    },
    candles.length ? 5000 : 1500,
    [token, apiInterval],
  );
  // Daily candles for the Overview's performance figures, once.
  useEffect(() => {
    if (!token || daily.length) return;
    let stop = false;
    const get = async (tries: number) => {
      const next = await read("loadChart", exchange, token, "ONE_DAY", symbol, name, null).catch(() => null);
      if (stop) return;
      if (next?.candles?.length) setDaily(next.candles);
      else if (tries > 0) setTimeout(() => void get(tries - 1), 3000);
    };
    void get(10);
    return () => {
      stop = true;
    };
  }, [token, exchange, symbol, name, daily.length]);

  // Trendlyne research, kept fresh while the window is open.
  usePoll(
    async () => {
      if (!data?.base || data.instrument && !["NSE", "BSE"].includes(data.instrument.exchange)) return;
      const r = await loadResearch(data.base);
      if (r) setResearch(r);
    },
    research && !research.waiting ? 120_000 : 4000,
    [data?.base],
  );

  const shown = useMemo(() => {
    const base = interval === "ONE_WEEK" ? toWeekly(candles) : candles;
    return withLive(base, quote);
  }, [candles, quote, interval]);

  // Save indicators and drawings for this chart (debounced).
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const persist = (nextInd: IndicatorKey[], nextDraw: Drawing[]) => {
    if (!token) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void saveChartLayout(exchange, token, { indicators: nextInd, drawings: nextDraw }), 800);
  };
  const toggleIndicator = (k: IndicatorKey) => {
    const next = indicators.includes(k) ? indicators.filter((x) => x !== k) : [...indicators, k];
    setIndicators(next);
    persist(next, drawings);
  };
  const addDrawing = (d: Drawing) => {
    const next = [...drawings, d];
    setDrawings(next);
    persist(indicators, next);
    if (d.kind === "level") setTool("none");
  };
  const clearDrawings = () => {
    setDrawings([]);
    persist(indicators, []);
  };

  const markers: ChartMarker[] = useMemo(
    () =>
      (data?.family?.trades ?? []).map((t) => ({
        time: Date.parse(t.date),
        side: t.side,
        text: `${t.side === "BUY" ? "B" : "S"} ${t.quantity}`,
      })),
    [data?.family?.trades],
  );
  const orderLines = useMemo(() => {
    const lines: { price: number; label: string; tone: "buy" | "sell" | "gtt" }[] = [];
    for (const o of data?.orders ?? []) {
      if (OPEN_STATUSES.has(o.status) && o.limitPrice) lines.push({ price: o.limitPrice, label: `${o.side === "BUY" ? "Buy" : "Sell"} ${o.quantity}`, tone: o.side === "BUY" ? "buy" : "sell" });
    }
    for (const g of data?.gtts ?? []) lines.push({ price: g.trigger, label: `GTT ${g.leg === "STOP_LOSS" ? "SL" : g.leg === "TARGET" ? "target" : ""} ${g.quantity}`.replace(/\s+/g, " "), tone: "gtt" });
    return lines;
  }, [data?.orders, data?.gtts]);

  const onPickPrice = (p: number) => {
    if (tool === "order") setPanel({ kind: "order", side: quote?.ltp && p > quote.ltp ? "SELL" : "BUY", price: p, quantity: qty });
    else if (tool === "gtt") setPanel({ kind: "gtt", ...(quote?.ltp && p > quote.ltp ? { target: p } : { stop: p }) });
    setTool("none");
  };

  const held = data?.family?.totals.angelQty || data?.family?.totals.booksQty || 0;
  const ltp = quote?.ltp ?? null;

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-[18px] font-semibold text-ink">{symbol}</h2>
          <span className="rounded-md bg-raised px-1.5 py-0.5 text-[11px] font-semibold text-muted">{exchange}</span>
        </div>
        <p className="truncate text-[12.5px] text-muted">
          {name}
          {held ? ` · family holds ${held.toLocaleString("en-IN")}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-1 text-right tabular-nums">
          <div className={`text-[17px] font-semibold ${tone(quote?.change ?? 0)}`}>
            <FlashPrice value={ltp} />
          </div>
          <div className={`text-[12px] ${tone(quote?.change ?? 0)}`}>
            {quote ? `${signed(quote.change)} (${pct(quote.changePct)})` : "–"}
          </div>
        </div>
        <button
          type="button"
          title={starred === "added" ? "Added to your watchlist" : "Add to watchlist"}
          aria-label="Add to watchlist"
          disabled={!token || starred === "added"}
          onClick={async () => {
            const r = await addToWatchlist(null, exchange, token);
            setStarred(r.error ?? "added");
          }}
          className={`grid h-9 w-9 place-items-center rounded-lg ring-1 ring-line ${starred === "added" ? "text-amber-500" : "text-muted hover:text-ink"}`}
        >
          {starred === "added" ? "★" : "☆"}
        </button>
        <button type="button" disabled={!inst} onClick={() => setPanel({ kind: "order", side: "BUY", price: ltp ?? undefined })} className="h-9 rounded-lg bg-emerald-600 px-4 text-[13px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40">
          Buy
        </button>
        <button type="button" disabled={!inst} onClick={() => setPanel({ kind: "order", side: "SELL", price: ltp ?? undefined })} className="h-9 rounded-lg bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-40">
          Sell
        </button>
        <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-[18px] text-muted ring-1 ring-line hover:text-ink">
          ×
        </button>
      </div>
      {starred && starred !== "added" && <p className="w-full text-xs text-down">{starred}</p>}
    </div>
  );

  const tabBar = (
    <div className="fw-strip flex gap-5 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] sm:px-5" role="tablist">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={tab === t.key}
          onClick={() => setTab(t.key)}
          className={`shrink-0 border-b-2 py-2.5 text-[13px] font-medium ${tab === t.key ? "border-brand-blue text-brand-blue" : "border-transparent text-muted hover:text-ink"}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  const toolBtn = (t: ChartTool, label: string, title: string) => (
    <button
      type="button"
      title={title}
      onClick={() => setTool(tool === t ? "none" : t)}
      className={`h-7 shrink-0 rounded-md px-2 text-[12px] font-medium ${tool === t ? "bg-brand-blue text-white" : "text-muted hover:bg-raised hover:text-ink"}`}
    >
      {label}
    </button>
  );

  const chartTab = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-1.5">
        {INTERVALS.map((i) => (
          <button
            key={i.key}
            type="button"
            onClick={() => setIntervalKey(i.key)}
            className={`h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold ${interval === i.key ? "bg-raised text-ink" : "text-muted hover:text-ink"}`}
          >
            {i.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        <div className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenu(menu ? null : "indicators");
            }}
            className="h-7 rounded-md px-2 text-[12px] font-medium text-muted hover:bg-raised hover:text-ink">
            Indicators{indicators.length ? ` (${indicators.length})` : ""}
          </button>
          {menu === "indicators" && (
            <div className="absolute left-0 top-8 z-30 w-60 rounded-xl border border-line bg-card p-1.5 shadow-soft" onClick={(e) => e.stopPropagation()}>
              {INDICATORS.map((i) => (
                <label key={i.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink hover:bg-raised">
                  <input type="checkbox" checked={indicators.includes(i.key)} onChange={() => toggleIndicator(i.key)} />
                  {i.label}
                  {i.key === "VWAP" && <span className="text-[11px] text-muted">intraday</span>}
                </label>
              ))}
            </div>
          )}
        </div>
        <span className="mx-1 h-4 w-px bg-line" />
        {toolBtn("level", "Level", "Click the chart to draw a horizontal level")}
        {toolBtn("trend", "Trend line", "Click two points on the chart")}
        {drawings.length > 0 && (
          <button type="button" onClick={clearDrawings} className="h-7 shrink-0 rounded-md px-2 text-[12px] font-medium text-muted hover:bg-raised hover:text-ink">
            Clear drawings
          </button>
        )}
        <span className="mx-1 h-4 w-px bg-line" />
        {toolBtn("order", "Order at price", "Click a price on the chart to open a limit order there")}
        {toolBtn("gtt", "SL / target", "Click a price: below the market sets a stop-loss GTT, above sets a target")}
        <button type="button" onClick={() => setPanel({ kind: "alert" })} className="h-7 shrink-0 rounded-md px-2 text-[12px] font-medium text-muted hover:bg-raised hover:text-ink">
          Alert
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* Quick chart trading, like Angel's instant buttons, but always a limit order with a confirm step. */}
        {inst && ltp && (
          <div className="absolute left-2 top-7 z-20 flex items-center gap-1">
            <button type="button" onClick={() => setPanel({ kind: "order", side: "BUY", price: ltp, quantity: qty })} className="h-7 rounded-md bg-emerald-600 px-2 text-[11.5px] font-semibold text-white">
              Buy @ {price(ltp)}
            </button>
            <input
              aria-label="Quantity"
              value={qty}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))}
              inputMode="numeric"
              className="h-7 w-14 rounded-md border border-line bg-card px-1.5 text-center text-[12px] text-ink"
            />
            <button type="button" onClick={() => setPanel({ kind: "order", side: "SELL", price: ltp, quantity: qty })} className="h-7 rounded-md bg-red-600 px-2 text-[11.5px] font-semibold text-white">
              Sell @ {price(ltp)}
            </button>
          </div>
        )}
        {tool !== "none" && (
          <div className="absolute right-16 top-7 z-20 rounded-md bg-brand-blue px-2 py-1 text-[11.5px] font-medium text-white">
            {tool === "level" ? "Click a price for the level" : tool === "trend" ? "Click two points" : tool === "order" ? "Click the price for your order" : "Click the trigger price"}
          </div>
        )}
        {shown.length ? (
          <StockChart
            candles={shown}
            intraday={!["ONE_DAY", "ONE_WEEK"].includes(interval)}
            indicators={indicators}
            drawings={drawings}
            markers={markers}
            orderLines={orderLines}
            tool={tool}
            onDraw={addDrawing}
            onPickPrice={onPickPrice}
          />
        ) : (
          <div className="grid h-full min-h-[320px] place-items-center text-sm text-muted">
            {!token ? (failed ? "This symbol was not found." : "Finding the symbol…") : chartError ? `Chart not available: ${chartError}` : "Loading candles from Angel through the office PC…"}
          </div>
        )}
      </div>
    </div>
  );

  const body = {
    chart: chartTab,
    overview: <OverviewTab quote={quote} daily={daily} research={research} />,
    fundamentals: <FundamentalsTab research={research} />,
    family: <FamilyTab data={data} ltp={ltp} onPanel={setPanel} />,
    news: <NewsTab research={research} />,
    orders: <OrdersTab data={data} />,
  }[tab];

  return (
    <div className="fixed inset-0 z-[70] flex items-stretch justify-center bg-black/50 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={`${symbol} details`} className="flex h-full w-full max-w-[1280px] flex-col overflow-hidden bg-card shadow-soft sm:h-[92vh] sm:rounded-2xl" onClick={() => menu && setMenu(null)}>
        {header}
        {tabBar}
        <div className="relative flex min-h-0 flex-1">
          <div className={`min-h-0 min-w-0 flex-1 ${tab === "chart" ? "" : "overflow-y-auto"}`}>{body}</div>
          {panel && data && (
            <ActionPanel
              panel={panel}
              data={data}
              quote={quote}
              research={research}
              onChange={setPanel}
              onClose={() => setPanel(null)}
              onDone={() => void reload()}
            />
          )}
        </div>
        {/* The holding menu's shortcuts, Angel-style, always one tap away. */}
        <div className="fw-strip flex gap-1.5 overflow-x-auto border-t border-line px-3 py-2 [scrollbar-width:none]">
          {(
            [
              ["depth", "Market depth"],
              ["gtt", "Set SL / target (GTT)"],
              ["breakup", "Quantity breakup"],
              ["dividends", "Dividends earned"],
              ["tax", "Tax if sold today"],
              ["alert", "Add alert"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPanel({ kind: k } as PanelState)}
              className={`h-8 shrink-0 rounded-lg px-3 text-[12.5px] font-medium ring-1 ring-line ${panel?.kind === k ? "bg-brand-blue/10 text-brand-blue" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
