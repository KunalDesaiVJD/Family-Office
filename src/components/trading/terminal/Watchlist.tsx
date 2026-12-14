"use client";

import { useEffect, useRef, useState } from "react";

import { findInstruments } from "@/app/(app)/broker-hub/trade/actions";
import type { WatchItemView } from "@/server/data/market";
import type { InstrumentOption } from "@/server/data/trading";
import { pct, price, signed, tone } from "./format";
import { FlashPrice } from "./FlashPrice";

interface Props {
  items: WatchItemView[];
  selectedKey: string | null;
  hasHoldings: boolean;
  onSelect: (item: WatchItemView) => void;
  onTrade: (item: WatchItemView, side: "BUY" | "SELL") => void;
  onAdd: (option: InstrumentOption) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onAddHoldings: () => Promise<void>;
}

/** Market watch: search to add, live price and change per symbol, quick Buy / Sell. */
export function Watchlist({ items, selectedKey, hasHoldings, onSelect, onTrade, onAdd, onRemove, onAddHoldings }: Props) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<InstrumentOption[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      const found = query.trim().length >= 2 ? await findInstruments(query) : [];
      if (n === seq.current) setOptions(found);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="flex h-full flex-col rounded-2xl border border-line bg-white shadow-sm">
      <div className="relative border-b border-line p-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search and add, e.g. RELIANCE"
          aria-label="Search symbols to add to the watchlist"
          className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink placeholder:text-muted focus:border-brand-blue focus:bg-white focus:outline-none"
        />
        {options.length > 0 && (
          <ul className="absolute left-3 right-3 z-20 mt-1 max-h-80 overflow-auto rounded-xl border border-line bg-white shadow-lg">
            {options.map((o) => (
              <li key={`${o.exchange}-${o.token}`}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                  onClick={async () => {
                    setQuery("");
                    setOptions([]);
                    await onAdd(o);
                  }}
                >
                  <span className="truncate font-medium text-ink">{o.symbol}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {o.exchange}
                    {o.expiry ? ` · ${o.expiry}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {items.length === 0 ? (
          <div className="space-y-3 p-6 text-center text-sm text-muted">
            <p>Your watchlist is empty. Search above to add symbols.</p>
            {hasHoldings && (
              <button type="button" onClick={() => void onAddHoldings()} className="font-medium text-brand-blue hover:underline">
                Add all my holdings
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((w) => (
              <li
                key={w.id}
                className={`group relative flex cursor-pointer items-center justify-between gap-2 px-4 py-3 ${selectedKey === w.key ? "bg-blue-50/60" : "hover:bg-slate-50"}`}
                onClick={() => onSelect(w)}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-ink">{w.symbol}</div>
                  <div className="text-xs text-muted">{w.exchange}</div>
                </div>
                <div className="text-right tabular-nums group-hover:invisible">
                  <div className={`text-sm font-semibold ${tone(w.change)}`}><FlashPrice value={w.ltp} /></div>
                  <div className="text-xs text-muted">
                    {signed(w.change)} ({pct(w.changePct)})
                  </div>
                </div>
                <div className="invisible absolute right-3 flex gap-1 group-hover:visible">
                  <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "BUY"); }} className="h-8 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-40">B</button>
                  <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "SELL"); }} className="h-8 rounded-xl bg-red-500 px-3 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-40">S</button>
                  <button type="button" aria-label={`Remove ${w.symbol}`} onClick={(e) => { e.stopPropagation(); void onRemove(w.id); }} className="h-8 rounded-xl border border-line bg-white px-2 text-xs text-muted hover:text-ink">✕</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
