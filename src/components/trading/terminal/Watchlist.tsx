"use client";

import { useEffect, useRef, useState } from "react";

import { findInstruments } from "@/app/(app)/broker-hub/trade/actions";
import type { WatchItemView, WatchlistTab } from "@/server/data/market";
import type { InstrumentOption } from "@/server/data/trading";
import { pct, price, signed, tone } from "./format";
import { FlashPrice } from "./FlashPrice";

interface Props {
  items: WatchItemView[];
  selectedKey: string | null;
  hasHoldings: boolean;
  onSelect: (item: WatchItemView) => void;
  onTrade: (item: WatchItemView, side: "BUY" | "SELL") => void;
  /** Resolves to an error message when the symbol could not be added. */
  onAdd: (option: InstrumentOption) => Promise<string | undefined>;
  onRemove: (id: string) => Promise<void>;
  onAddHoldings: () => Promise<void>;
  lists: WatchlistTab[];
  activeListId: string | null;
  onSwitchList: (id: string) => void;
  onCreateList: (name: string) => Promise<string | undefined>;
  onRenameList: (id: string, name: string) => Promise<string | undefined>;
  onDeleteList: (id: string) => Promise<void>;
  /** Phone layout: bigger rows, tap to open; no hover-only buttons. */
  phone?: boolean;
  /** Full-width panel: one table row per symbol with day range, volume and 52-week band. */
  table?: boolean;
}

/** Market watch: named lists as tabs, search to add, live price and change per symbol, quick Buy / Sell. */
export function Watchlist({
  items,
  selectedKey,
  hasHoldings,
  onSelect,
  onTrade,
  onAdd,
  onRemove,
  onAddHoldings,
  lists,
  activeListId,
  onSwitchList,
  onCreateList,
  onRenameList,
  onDeleteList,
  phone = false,
  table = false,
}: Props) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<InstrumentOption[]>([]);
  const [error, setError] = useState("");
  const active = lists.find((l) => l.id === activeListId) ?? null;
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
        <ListTabs
          lists={lists}
          activeId={active?.id ?? null}
          editing={editing}
          onEdit={() => setEditing((e) => !e)}
          onSwitch={(id) => {
            setEditing(false);
            setError("");
            onSwitchList(id);
          }}
          onCreate={async () => {
            setError((await onCreateList(`Watchlist ${lists.length + 1}`)) ?? "");
            setEditing(true);
          }}
        />
        {editing && active && (
          <ListEditor
            key={active.id}
            list={active}
            onRename={async (name) => setError((await onRenameList(active.id, name)) ?? "")}
            onDelete={async () => {
              setEditing(false);
              await onDeleteList(active.id);
            }}
          />
        )}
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
                    setError((await onAdd(o)) ?? "");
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
        {error && <p role="alert" className="mt-2 px-1 text-xs text-down">{error}</p>}
      </div>

      <div className={phone ? "" : "min-h-0 flex-1 overflow-auto"}>
        {items.length === 0 ? (
          <div className="space-y-3 p-6 text-center text-sm text-muted">
            <p>{active ? `${active.name} is empty.` : "Your watchlist is empty."} Search above to add symbols.</p>
            {hasHoldings && (
              <button type="button" onClick={() => void onAddHoldings()} className="font-medium text-brand-blue hover:underline">
                Add all my holdings
              </button>
            )}
          </div>
        ) : table ? (
          <WatchTable items={items} onSelect={onSelect} onTrade={onTrade} onRemove={onRemove} />
        ) : (
          <ul className="divide-y divide-line">
            {items.map((w) =>
              phone ? (
                <li key={w.id} className="flex items-center">
                  {editing && (
                    <button type="button" aria-label={`Remove ${w.symbol}`} onClick={() => void onRemove(w.id)} className="ml-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-500 text-lg leading-none text-white">−</button>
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

const volume = (v: number) => (v > 0 ? v.toLocaleString("en-IN") : "-");

/** Where the price sits between two bounds, as a 0-100 position for a small marker. */
function bandPos(v: number | null, lo: number, hi: number): number | null {
  if (v == null || !(hi > lo)) return null;
  return Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100));
}

function Band({ v, lo, hi }: { v: number | null; lo: number; hi: number }) {
  const p = bandPos(v, lo, hi);
  if (p == null) return <span className="text-muted">-</span>;
  return (
    <div className="flex items-center gap-2 text-[11px] tabular-nums text-muted">
      <span>{price(lo)}</span>
      <span className="relative h-1 w-16 rounded-full bg-raised">
        <span className="absolute -top-[3px] h-2.5 w-[3px] rounded bg-brand-blue" style={{ left: `calc(${p}% - 1px)` }} />
      </span>
      <span>{price(hi)}</span>
    </div>
  );
}

function WatchTable({
  items,
  onSelect,
  onTrade,
  onRemove,
}: {
  items: WatchItemView[];
  onSelect: (item: WatchItemView) => void;
  onTrade: (item: WatchItemView, side: "BUY" | "SELL") => void;
  onRemove: (id: string) => Promise<void>;
}) {
  const th = "px-3 py-2.5 text-right font-medium";
  return (
    <table className="w-full min-w-[980px] text-[13px]">
      <thead className="sticky top-0 z-10 bg-card text-[11.5px] uppercase tracking-wide text-muted shadow-[inset_0_-1px_0_var(--fw-line)]">
        <tr>
          <th className="px-4 py-2.5 text-left font-medium">Symbol</th>
          <th className={th}>LTP</th>
          <th className={th}>Change</th>
          <th className={th}>Open</th>
          <th className={th}>High</th>
          <th className={th}>Low</th>
          <th className={th}>Prev close</th>
          <th className={th}>Volume</th>
          <th className="px-3 py-2.5 text-left font-medium">Day range</th>
          <th className="px-3 py-2.5 text-left font-medium">52-week range</th>
          <th className="px-4 py-2.5 text-right font-medium">Trade</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {items.map((w) => (
          <tr key={w.id} className="cursor-pointer hover:bg-raised" onClick={() => onSelect(w)}>
            <td className="px-4 py-2.5">
              <div className="font-semibold text-ink">{w.symbol}</div>
              <div className="max-w-[220px] truncate text-[11px] text-muted">{w.exchange} · {w.name}</div>
            </td>
            <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${tone(w.change)}`}><FlashPrice value={w.ltp} /></td>
            <td className={`px-3 py-2.5 text-right tabular-nums ${tone(w.change)}`}>
              {signed(w.change)}
              <div className="text-[11px]">{pct(w.changePct)}</div>
            </td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ink">{w.open ? price(w.open) : "-"}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ink">{w.high ? price(w.high) : "-"}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ink">{w.low ? price(w.low) : "-"}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ink">{w.prevClose ? price(w.prevClose) : "-"}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ink">{volume(w.volume)}</td>
            <td className="px-3 py-2.5"><Band v={w.ltp} lo={w.low} hi={w.high} /></td>
            <td className="px-3 py-2.5"><Band v={w.ltp} lo={w.week52Low} hi={w.week52High} /></td>
            <td className="px-4 py-2.5">
              <div className="flex justify-end gap-1">
                <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "BUY"); }} className="h-7 rounded-full bg-emerald-500 px-3 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-40">B</button>
                <button type="button" disabled={!w.instrument} onClick={(e) => { e.stopPropagation(); onTrade(w, "SELL"); }} className="h-7 rounded-full bg-red-500 px-3 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-40">S</button>
                <button type="button" aria-label={`Remove ${w.symbol}`} onClick={(e) => { e.stopPropagation(); void onRemove(w.id); }} className="h-7 rounded-full bg-card px-2 text-xs text-muted ring-1 ring-line hover:text-ink">✕</button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ListTabs({
  lists,
  activeId,
  editing,
  onEdit,
  onSwitch,
  onCreate,
}: {
  lists: WatchlistTab[];
  activeId: string | null;
  editing: boolean;
  onEdit: () => void;
  onSwitch: (id: string) => void;
  onCreate: () => Promise<void>;
}) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <div role="tablist" aria-label="Watchlists" className="fw-strip flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
        {lists.length === 0 && <span className="px-1 py-1 text-[13px] font-semibold text-ink">Watchlist</span>}
        {lists.map((l) => (
          <button
            key={l.id}
            type="button"
            role="tab"
            aria-selected={l.id === activeId}
            onClick={() => onSwitch(l.id)}
            title={`${l.name}: ${l.count} ${l.count === 1 ? "symbol" : "symbols"}`}
            className={`flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors ${
              l.id === activeId ? "bg-brand-blue/15 text-brand-blue" : "text-muted hover:bg-raised hover:text-ink"
            }`}
          >
            {l.name}
            {/* Symbol count as a separate badge, so "Watchlist 1" with 2 symbols never reads as "Watchlist 1 2". */}
            <span aria-hidden className={`min-w-[1.25rem] rounded-full px-1.5 py-px text-center text-[10.5px] font-semibold leading-4 ${l.id === activeId ? "bg-brand-blue text-white" : "bg-raised text-muted ring-1 ring-line"}`}>{l.count}</span>
          </button>
        ))}
        {lists.length < 10 && (
          <button type="button" onClick={() => void onCreate()} aria-label="New watchlist" title="New watchlist" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[18px] leading-none text-muted hover:bg-raised hover:text-ink">
            +
          </button>
        )}
      </div>
      {lists.length > 0 && (
        <button type="button" onClick={onEdit} className="flex h-9 shrink-0 items-center px-2 text-[13px] font-medium text-brand-blue">
          {editing ? "Done" : "Edit"}
        </button>
      )}
    </div>
  );
}

/** Rename the open list, or delete it (two taps, no browser dialog). */
function ListEditor({ list, onRename, onDelete }: { list: WatchlistTab; onRename: (name: string) => Promise<void>; onDelete: () => Promise<void> }) {
  const [name, setName] = useState(list.name);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="mb-2 flex items-center gap-2 rounded-xl bg-raised p-2">
      <input
        value={name}
        maxLength={24}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() !== list.name && void onRename(name)}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
        aria-label="Watchlist name"
        className="h-8 min-w-0 flex-1 rounded-lg border-0 bg-card px-2.5 text-base text-ink focus:outline-none focus:ring-2 focus:ring-brand-blue/30 sm:text-[13px]"
      />
      <button
        type="button"
        onClick={() => (confirm ? void onDelete() : setConfirm(true))}
        onBlur={() => setConfirm(false)}
        className={`h-8 shrink-0 rounded-lg px-3 text-[12.5px] font-medium ${confirm ? "bg-red-600 text-white" : "text-down hover:bg-down/10"}`}
      >
        {confirm ? `Delete ${list.count} symbols?` : "Delete list"}
      </button>
    </div>
  );
}
