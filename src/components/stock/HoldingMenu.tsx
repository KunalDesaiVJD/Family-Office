"use client";

import { useEffect, useRef, useState } from "react";

import { useStockWindow, type OpenOptions } from "@/components/stock/window/StockWindowProvider";
import { baseSymbol } from "@/lib/portfolio/stockView";

const ITEMS: { label: string; opts: OpenOptions; divider?: boolean }[] = [
  { label: "Market depth", opts: { tab: "chart", panel: "depth" } },
  { label: "Charts", opts: { tab: "chart" } },
  { label: "Stock details", opts: { tab: "overview" }, divider: true },
  { label: "Fundamentals", opts: { tab: "fundamentals" } },
  { label: "News and events", opts: { tab: "news" } },
  { label: "Set SL / target with GTT", opts: { tab: "chart", panel: "gtt" }, divider: true },
  { label: "Quantity breakup", opts: { tab: "family", panel: "breakup" } },
  { label: "Dividends earned", opts: { tab: "family", panel: "dividends" } },
  { label: "Tax if sold today", opts: { tab: "family", panel: "tax" } },
  { label: "Who holds it in the family", opts: { tab: "family" } },
  { label: "Add alert", opts: { tab: "chart", panel: "alert" }, divider: true },
];

/**
 * Angel-style B / S buttons and the ⋮ menu for a holding row. Every item opens
 * the stock window on the right tab, with the matching panel.
 */
export function HoldingMenu({ symbol, exchange, token }: { symbol: string; exchange?: string; token?: string }) {
  const stock = useStockWindow();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ref = { symbol: baseSymbol(symbol), exchange, token };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={box} className="relative inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button type="button" title="Buy" onClick={() => stock.open(ref, { tab: "chart", side: "BUY" })} className="h-7 w-7 rounded-md bg-emerald-600/90 text-[12px] font-semibold text-white hover:bg-emerald-600">
        B
      </button>
      <button type="button" title="Sell" onClick={() => stock.open(ref, { tab: "family", side: "SELL" })} className="h-7 w-7 rounded-md bg-red-600/90 text-[12px] font-semibold text-white hover:bg-red-600">
        S
      </button>
      <button
        type="button"
        aria-label={`More for ${ref.symbol}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid h-7 w-7 place-items-center rounded-md text-[16px] leading-none text-muted ring-1 ring-line hover:text-ink"
      >
        ⋮
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-8 z-40 w-60 rounded-xl border border-line bg-card p-1.5 text-left shadow-soft">
          {ITEMS.map((i) => (
            <div key={i.label}>
              {i.divider && <div className="my-1 border-t border-dashed border-line" />}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  stock.open(ref, i.opts);
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-[13px] text-ink hover:bg-raised"
              >
                {i.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
