"use client";

import { useEffect, useState } from "react";

import type { LiveTick } from "@/lib/market/smartStream";

import { useLive } from "./LiveProvider";

/** The fields of a holding that move with the price. */
export interface PricedHolding {
  key: string;
  quantity: number;
  invested: number;
  ltp: number;
  current: number;
  dayPnl: number;
  pnl?: number;
  pnlPct?: number;
  dayPct?: number;
}

/** A holding re-priced at a live tick from the office PC. */
export function patchHolding<H extends PricedHolding>(h: H, t: LiveTick): H {
  if (!(t.l > 0)) return h;
  const current = h.quantity * t.l;
  const prevClose = t.pc && t.pc > 0 ? t.pc : 0;
  const next: H = { ...h, ltp: t.l, current, dayPnl: prevClose ? h.quantity * (t.l - prevClose) : h.dayPnl };
  if ("pnl" in h) next.pnl = current - h.invested;
  if ("pnlPct" in h) next.pnlPct = h.invested ? ((current - h.invested) / h.invested) * 100 : 0;
  if ("dayPct" in h && prevClose) next.dayPct = ((t.l - prevClose) / prevClose) * 100;
  return next;
}

/** Holdings that tick live with Angel's stream; resets when the server sends new rows. */
export function useLiveHoldings<H extends PricedHolding>(initial: H[]): H[] {
  const [rows, setRows] = useState(initial);
  useEffect(() => setRows(initial), [initial]);
  useLive(["ticks"], (e) => {
    if (!e.q?.length) return;
    const ticks = new Map(e.q.map((t) => [t.k, t]));
    setRows((hs) => (hs.some((h) => ticks.has(h.key)) ? hs.map((h) => (ticks.has(h.key) ? patchHolding(h, ticks.get(h.key)!) : h)) : hs));
  });
  return rows;
}
