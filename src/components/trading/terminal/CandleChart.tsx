"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { Candle } from "@/lib/market/marketData";

const UP = "rgb(var(--fw-up))";
const DOWN = "rgb(var(--fw-down))";
const PAD_RIGHT = 64;
const PAD_BOTTOM = 22;

function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/** Candlestick chart with volume, drawn in SVG (no chart library). */
export function CandleChart({ candles, daily, lastPrice, height = 380 }: { candles: Candle[]; daily: boolean; lastPrice: number | null; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(320, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const plotW = width - PAD_RIGHT;
  const slot = 8;
  const visible = useMemo(() => candles.slice(-Math.max(20, Math.floor(plotW / slot))), [candles, plotW]);

  if (visible.length === 0) {
    return <div ref={box} style={{ height }} className="grid place-items-center text-sm text-muted">No price history yet.</div>;
  }

  const priceH = (height - PAD_BOTTOM) * 0.8;
  const volTop = priceH + 6;
  const volH = height - PAD_BOTTOM - volTop;
  let lo = Math.min(...visible.map((c) => c.low));
  let hi = Math.max(...visible.map((c) => c.high));
  if (lastPrice) {
    lo = Math.min(lo, lastPrice);
    hi = Math.max(hi, lastPrice);
  }
  const padP = (hi - lo || hi * 0.01 || 1) * 0.06;
  lo -= padP;
  hi += padP;
  const maxVol = Math.max(1, ...visible.map((c) => c.volume));
  const step = plotW / visible.length;
  const bodyW = Math.max(1, Math.min(10, step * 0.65));
  const x = (i: number) => i * step + step / 2;
  const y = (p: number) => ((hi - p) / (hi - lo)) * priceH;

  const ticks = niceTicks(lo, hi, 6);
  const labelEvery = Math.max(1, Math.ceil(visible.length / Math.max(2, Math.floor(plotW / 90))));
  const shown = hover !== null ? visible[hover] : visible[visible.length - 1];
  const fmt = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lastY = lastPrice ? y(lastPrice) : null;
  const lastUp = lastPrice !== null && lastPrice >= visible[visible.length - 1].open;

  return (
    <div ref={box} className="relative select-none" style={{ height }}>
      <div className="pointer-events-none absolute left-2 right-16 top-1 z-10 flex flex-wrap gap-x-3 text-xs tabular-nums text-muted">
        <span>{daily ? dateFmt.format(shown.time) : `${dateFmt.format(shown.time)} ${timeFmt.format(shown.time)}`}</span>
        <span>O <b className="font-medium text-ink">{fmt(shown.open)}</b></span>
        <span>H <b className="font-medium text-ink">{fmt(shown.high)}</b></span>
        <span>L <b className="font-medium text-ink">{fmt(shown.low)}</b></span>
        <span>C <b className={`font-medium ${shown.close >= shown.open ? "text-up" : "text-down"}`}>{fmt(shown.close)}</b></span>
        {shown.volume > 0 && <span>Vol <b className="font-medium text-ink">{shown.volume.toLocaleString("en-IN")}</b></span>}
      </div>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Price chart"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((e.clientX - rect.left) / step);
          setHover(i >= 0 && i < visible.length ? i : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} style={{ stroke: "var(--fw-grid)" }} />
            <text x={plotW + 6} y={y(t) + 4} fontSize={11} className="fill-muted tabular-nums">{fmt(t)}</text>
          </g>
        ))}
        {visible.map((c, i) =>
          i % labelEvery === 0 && x(i) > 24 && x(i) < plotW - 24 ? (
            <text key={`t${c.time}`} x={x(i)} y={height - 6} fontSize={11} className="fill-muted" textAnchor="middle">
              {daily ? dateFmt.format(c.time) : timeFmt.format(c.time) === "09:15" ? dateFmt.format(c.time) : timeFmt.format(c.time)}
            </text>
          ) : null,
        )}
        {visible.map((c, i) => {
          const color = c.close >= c.open ? UP : DOWN;
          const top = y(Math.max(c.open, c.close));
          const h = Math.max(1, Math.abs(y(c.open) - y(c.close)));
          const vh = (c.volume / maxVol) * volH;
          return (
            <g key={c.time}>
              <rect x={x(i) - bodyW / 2} y={volTop + volH - vh} width={bodyW} height={vh} style={{ fill: color }} opacity={0.25} />
              <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} style={{ stroke: color }} strokeWidth={1} />
              <rect x={x(i) - bodyW / 2} y={top} width={bodyW} height={h} style={{ fill: color }} rx={0.5} />
            </g>
          );
        })}
        {lastY !== null && (
          <g>
            <line x1={0} x2={plotW} y1={lastY} y2={lastY} style={{ stroke: lastUp ? UP : DOWN }} strokeDasharray="3 3" />
            <rect x={plotW + 1} y={lastY - 9} width={PAD_RIGHT - 2} height={18} rx={4} style={{ fill: lastUp ? UP : DOWN }} />
            <text x={plotW + 6} y={lastY + 4} fontSize={11} fill="#fff" fontWeight={600} className="tabular-nums">{fmt(lastPrice!)}</text>
          </g>
        )}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={height - PAD_BOTTOM} stroke="#94a3b8" strokeDasharray="2 3" />}
      </svg>
    </div>
  );
}
