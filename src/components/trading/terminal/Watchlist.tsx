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
  /** Phone layout: bigger rows, tap to open; no hover-only buttons. */
  phone?: boolean;
}

/** Market watch: search to add, live price and change per symbol, quick Buy / Sell. */
export function Watchlist({ items, selectedKey, hasHoldings, onSelect, onTrade, onAdd, onRemove, onAddHoldings, phone = false }: Props) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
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
    <div className="flex h-full flex-col">
      <div className="relative border-b border-line p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[13px] font-semibold text-ink">Watchlist</span>
          {phone && items.length > 0 ? (
            <button type="button" onClick={() => setEditing((e) => !e)} className="text-[13px] font-medium text-brand-blue">{editing ? "Done" : "Edit"}</button>
          ) : (
            <span className="text-[11px] text-muted">{items.length} symbols</span>
          )}
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search and add, e.g. RELIANCE"
          type="search"
          enterKeyHint="search"
          aria-label="Search symbols to add to the watchlist"
          className="h-10 w-full rounded-full border-0 bg-slate-900/[0.05] px-4 text-base text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-brand-blue/30 sm:text-sm"
        />
        {options.length > 0 && (
          <ul className="absolute left-3 right-3 z-20 mt-1 max-h-80 overflow-auto rounded-xl border border-line bg-card shadow-soft">
            {options.map((o) => (
              <li key={`${o.exchange}-${o.token}`}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-raised"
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

      <div className={phone ? "" : "min-h-0 flex-1 overflow-auto"}>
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
            {items.map((w) =>
              phone ? (
                <li key={w.id} className="flex items-center">
                  {editing && (
                    <button type="button" aria-label={`Remove ${w.symbol}`} onClick={() => void onRemove(w.id)} className="ml-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-500 text-lg leading-none text-white">−</button>
                  )}
                  <button type="button" onClick={() => !editing && onSelect(w)} className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-raised">
                    <div className="min-w-0">
                      <div className="truncate text-[15px] font-semibold text-ink">{w.symbol}</div>
                      <div className="truncate text-xs text-muted">{w.exchange} · {w.name}</div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-[15px] font-semibold text-ink"><FlashPrice value={w.ltp} /></div>
                      <span className={`mt-0.5 inline-block rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${w.change > 0 ? "bg-up/15 text-up" : w.change < 0 ? "bg-down/15 text-down" : "bg-slate-500/10 text-muted"}`}>
                        {pct(w.changePct)}
                      </span>
                    </div>
                  </button>
                </li>
              ) : (
                <li
                  key={w.id}
                  className={`group relative flex cursor-pointer items-center justify-between gap-2 px-4 py-2.5 transition-colors ${selectedKey === w.key ? "bg-brand-blue/[0.08]" : "hover:bg-raised"}`}
                  onClick={() => onSelect(w)}
                >
                  {selectedKey === w.key && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand-blue" aria-hidden />}
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold text-ink">{w.symbol}</div>
                    <div className="text-[11px] text-muted">{w.exchange}</div>
                  </div>
                  <div className="text-right tabular-nums group-hover:invisible">
                    <div className={`text-[13.5px] font-semibold ${tone(w.change)}`}><FlashPrice value={w.ltp} /></div>
                    <div className="text-[11px] text-muted">
                      {signed(w.change)} ({pct(w.changePct)})
                    </div>
                  </div>
                  <div className="invisible absolute right-3 flex gap-1 group-hover:visible">
                    <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "BUY"); }} className="h-7 rounded-full bg-emerald-500 px-3 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-40">B</button>
                    <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "SELL"); }} className="h-7 rounded-full bg-red-500 px-3 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-40">S</button>
                    <button type="button" aria-label={`Remove ${w.symbol}`} onClick={(e) => { e.stopPropagation(); void onRemove(w.id); }} className="h-7 rounded-full bg-card px-2 text-xs text-muted ring-1 ring-line hover:text-ink">✕</button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
