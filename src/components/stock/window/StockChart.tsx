"use client";

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  INDICATORS,
  atr,
  bollinger,
  ema,
  macd,
  obv,
  rsi,
  sma,
  supertrend,
  vwap,
  type IndicatorKey,
  type Series,
} from "@/lib/market/indicators";
import type { Candle } from "@/lib/market/marketData";

/** A drawing the user saved on this stock's chart. */
export type Drawing =
  | { id: string; kind: "level"; price: number }
  | { id: string; kind: "trend"; a: { t: number; p: number }; b: { t: number; p: number } };

export type ChartTool = "none" | "level" | "trend" | "order" | "gtt";

export interface ChartMarker {
  /** Milliseconds. */
  time: number;
  side: "BUY" | "SELL";
  text: string;
}

interface Props {
  candles: Candle[];
  intraday: boolean;
  indicators: IndicatorKey[];
  drawings: Drawing[];
  markers: ChartMarker[];
  /** Price lines for open orders / GTTs, drawn dashed. */
  orderLines: { price: number; label: string; tone: "buy" | "sell" | "gtt" }[];
  tool: ChartTool;
  onDraw: (d: Drawing) => void;
  /** A click in "order" or "gtt" mode: the price under the pointer. */
  onPickPrice: (price: number) => void;
}

// India time on the axis: shift UTC seconds by +5:30 (lightweight-charts shows UTC).
const IST = 330 * 60;
const toTime = (ms: number) => (Math.floor(ms / 1000) + IST) as UTCTimestamp;
const fromTime = (t: Time) => ((t as number) - IST) * 1000;

function cssColor(name: string, alpha = 1): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v) return "#888";
  return v.startsWith("#") ? v : `rgba(${v.split(/\s+/).join(",")},${alpha})`;
}

const PALETTE = ["#2563eb", "#f59e0b", "#a855f7", "#0ea5e9", "#ec4899", "#14b8a6"];

function line(values: Series, candles: Candle[]) {
  const out: { time: UTCTimestamp; value: number }[] = [];
  values.forEach((v, i) => v !== null && Number.isFinite(v) && out.push({ time: toTime(candles[i].time), value: v }));
  return out;
}

/**
 * Candlestick chart on TradingView Lightweight Charts: volume, indicators
 * (over price or in panes below), saved levels and trend lines, family buy
 * and sell markers, order lines, and click-to-price for chart trading.
 */
export function StockChart({ candles, intraday, indicators, drawings, markers, orderLines, tool, onDraw, onPickPrice }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const extraRef = useRef<ISeriesApi<"Line" | "Histogram">[]>([]);
  const linesRef = useRef<IPriceLine[]>([]);
  const [theme, setTheme] = useState(0);
  const [legend, setLegend] = useState<Candle | null>(null);
  const pending = useRef<{ t: number; p: number } | null>(null);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const cbRef = useRef({ onDraw, onPickPrice });
  cbRef.current = { onDraw, onPickPrice };

  // Follow the app's light / dark switch.
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme((n) => n + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 6, borderVisible: false },
      rightPriceScale: { borderVisible: false },
      localization: { locale: "en-IN" },
    });
    const price = chart.addSeries(CandlestickSeries, { priceLineVisible: true });
    price.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
    chartRef.current = chart;
    priceRef.current = price;
    const click = (p: MouseEventParams) => {
      if (!p.point || !priceRef.current) return;
      const at = priceRef.current.coordinateToPrice(p.point.y);
      if (at === null) return;
      const value = Math.round(Number(at) * 20) / 20;
      const mode = toolRef.current;
      if (mode === "level") cbRef.current.onDraw({ id: crypto.randomUUID(), kind: "level", price: value });
      else if (mode === "order" || mode === "gtt") cbRef.current.onPickPrice(value);
      else if (mode === "trend" && p.time !== undefined) {
        const pt = { t: fromTime(p.time), p: value };
        if (!pending.current) pending.current = pt;
        else {
          const a = pending.current;
          pending.current = null;
          if (a.t !== pt.t) cbRef.current.onDraw({ id: crypto.randomUUID(), kind: "trend", a: a.t < pt.t ? a : pt, b: a.t < pt.t ? pt : a });
        }
      }
    };
    chart.subscribeClick(click);
    return () => {
      chart.unsubscribeClick(click);
      chart.remove();
      chartRef.current = null;
      priceRef.current = null;
      extraRef.current = [];
      linesRef.current = [];
    };
  }, []);

  // Colours.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !priceRef.current) return;
    const up = cssColor("--fw-up");
    const down = cssColor("--fw-down");
    chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: cssColor("--fw-muted"), fontFamily: "inherit", attributionLogo: true },
      grid: { vertLines: { color: cssColor("--fw-line", 0.5) }, horzLines: { color: cssColor("--fw-line", 0.5) } },
    });
    priceRef.current.applyOptions({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false });
  }, [theme]);

  const closes = useMemo(() => candles.map((c) => c.close), [candles]);
  const firstLoad = useRef(true);

  // Data, volume and indicators.
  useEffect(() => {
    const chart = chartRef.current;
    const price = priceRef.current;
    if (!chart || !price) return;
    price.setData(candles.map((c) => ({ time: toTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    for (const s of extraRef.current) chart.removeSeries(s);
    extraRef.current = [];
    // Drop empty panes left by indicators that were switched off.
    while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);

    const up = cssColor("--fw-up", 0.45);
    const down = cssColor("--fw-down", 0.45);
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    vol.setData(candles.map((c) => ({ time: toTime(c.time), value: c.volume, color: c.close >= c.open ? up : down })));
    extraRef.current.push(vol);

    let colour = 0;
    let pane = 0;
    const add = (values: Series, opts: { color?: string; pane?: number; width?: 1 | 2; dashed?: boolean; title?: string } = {}) => {
      const s = chart.addSeries(
        LineSeries,
        {
          color: opts.color ?? PALETTE[colour++ % PALETTE.length],
          lineWidth: opts.width ?? 1,
          lineStyle: opts.dashed ? LineStyle.Dashed : LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: (opts.pane ?? 0) > 0,
          crosshairMarkerVisible: false,
          title: opts.title,
        },
        opts.pane ?? 0,
      );
      s.setData(line(values, candles));
      extraRef.current.push(s);
      return s;
    };
    for (const key of indicators) {
      switch (key) {
        case "SMA20":
          add(sma(closes, 20));
          break;
        case "SMA50":
          add(sma(closes, 50));
          break;
        case "SMA200":
          add(sma(closes, 200));
          break;
        case "EMA9":
          add(ema(closes, 9));
          break;
        case "EMA21":
          add(ema(closes, 21));
          break;
        case "VWAP":
          if (intraday) add(vwap(candles), { color: "#f59e0b", width: 2 });
          break;
        case "BB": {
          const b = bollinger(closes);
          const c = PALETTE[colour++ % PALETTE.length];
          add(b.upper, { color: c, dashed: true });
          add(b.mid, { color: c });
          add(b.lower, { color: c, dashed: true });
          break;
        }
        case "ST": {
          const st = supertrend(candles);
          add(st.line.map((v, i) => (st.dir[i] === 1 ? v : null)), { color: cssColor("--fw-up"), width: 2 });
          add(st.line.map((v, i) => (st.dir[i] === -1 ? v : null)), { color: cssColor("--fw-down"), width: 2 });
          break;
        }
        case "RSI": {
          pane += 1;
          const s = add(rsi(closes), { pane, color: "#a855f7", title: "RSI" });
          s.createPriceLine({ price: 70, color: cssColor("--fw-muted", 0.6), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "" });
          s.createPriceLine({ price: 30, color: cssColor("--fw-muted", 0.6), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "" });
          break;
        }
        case "MACD": {
          pane += 1;
          const m = macd(closes);
          const h = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
          h.setData(m.hist.flatMap((v, i) => (v === null ? [] : [{ time: toTime(candles[i].time), value: v, color: v >= 0 ? up : down }])));
          extraRef.current.push(h);
          add(m.macd, { pane, color: "#2563eb", title: "MACD" });
          add(m.signal, { pane, color: "#f59e0b" });
          break;
        }
        case "ATR":
          pane += 1;
          add(atr(candles), { pane, color: "#0ea5e9", title: "ATR" });
          break;
        case "OBV":
          pane += 1;
          add(obv(candles), { pane, color: "#14b8a6", title: "OBV" });
          break;
      }
    }
    // Indicator panes share a third of the height; the price pane keeps two thirds.
    const panes = chart.panes();
    if (panes.length > 1) panes.forEach((p, i) => p.setStretchFactor(i === 0 ? 2 : 1 / (panes.length - 1)));

    // Saved trend lines.
    for (const d of drawings) {
      if (d.kind !== "trend") continue;
      const s = chart.addSeries(LineSeries, { color: "#2563eb", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, 0);
      s.setData([
        { time: toTime(d.a.t), value: d.a.p },
        { time: toTime(d.b.t), value: d.b.p },
      ]);
      extraRef.current.push(s);
    }

    if (firstLoad.current && candles.length) {
      firstLoad.current = false;
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - 120), to: candles.length + 5 });
    }
  }, [candles, closes, indicators, drawings, intraday, theme]);

  // Price lines: saved levels and open orders.
  useEffect(() => {
    const price = priceRef.current;
    if (!price) return;
    for (const l of linesRef.current) price.removePriceLine(l);
    linesRef.current = [];
    for (const d of drawings) {
      if (d.kind === "level") linesRef.current.push(price.createPriceLine({ price: d.price, color: "#2563eb", lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: "" }));
    }
    for (const o of orderLines) {
      const color = o.tone === "buy" ? cssColor("--fw-up") : o.tone === "sell" ? cssColor("--fw-down") : "#f59e0b";
      linesRef.current.push(price.createPriceLine({ price: o.price, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: o.label }));
    }
  }, [drawings, orderLines, theme]);

  // Family buy / sell markers, snapped to the bar they fall in.
  useEffect(() => {
    const price = priceRef.current;
    if (!price || !candles.length) return;
    const bars = candles.map((c) => c.time);
    const snapped: SeriesMarker<Time>[] = [];
    for (const m of markers) {
      if (m.time < bars[0]) continue;
      let i = bars.length - 1;
      while (i > 0 && bars[i] > m.time) i--;
      snapped.push({
        time: toTime(bars[i]),
        position: m.side === "BUY" ? "belowBar" : "aboveBar",
        shape: m.side === "BUY" ? "arrowUp" : "arrowDown",
        color: m.side === "BUY" ? cssColor("--fw-up") : cssColor("--fw-down"),
        text: m.text,
      });
    }
    snapped.sort((a, b) => (a.time as number) - (b.time as number));
    const plugin = createSeriesMarkers(price, snapped);
    return () => {
      // The chart may already be gone (window closed or tab switched).
      if (!chartRef.current) return;
      try {
        plugin.detach();
      } catch {
        // Already disposed with its series.
      }
    };
  }, [markers, candles, theme]);

  // OHLC legend follows the crosshair.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const move = (p: MouseEventParams) => {
      if (p.time === undefined) return setLegend(null);
      const t = fromTime(p.time);
      setLegend(candles.find((c) => c.time === t) ?? null);
    };
    chart.subscribeCrosshairMove(move);
    return () => chart.unsubscribeCrosshairMove(move);
  }, [candles]);

  const shown = legend ?? candles[candles.length - 1];
  const f = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="relative h-full min-h-[260px]">
      {shown && (
        <div className="pointer-events-none absolute left-2 top-1 z-10 flex flex-wrap gap-x-3 text-[11.5px] tabular-nums text-muted">
          <span>O <b className="text-ink">{f(shown.open)}</b></span>
          <span>H <b className="text-ink">{f(shown.high)}</b></span>
          <span>L <b className="text-ink">{f(shown.low)}</b></span>
          <span>C <b className={shown.close >= shown.open ? "text-up" : "text-down"}>{f(shown.close)}</b></span>
          <span>Vol <b className="text-ink">{shown.volume.toLocaleString("en-IN")}</b></span>
        </div>
      )}
      <div ref={box} className={`h-full w-full ${tool !== "none" ? "cursor-crosshair" : ""}`} />
    </div>
  );
}

export const INDICATOR_LIST = INDICATORS;
