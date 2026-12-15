"use client";

import { read } from "@/lib/read/readClient";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  addHoldingsToWatchlist,
  addToWatchlist,
  createWatchlist,
  deleteWatchlist,
  removeFromWatchlist,
  renameWatchlist,
} from "@/app/(app)/broker-hub/trade/marketActions";
import { Icon } from "@/components/icons";
import { Watchlist } from "@/components/trading/terminal/Watchlist";
import { ROUTES } from "@/config/routes";
import { useLive } from "@/lib/live/LiveProvider";
import { applyTick } from "@/lib/market/smartStream";
import type { WatchItemView, WatchlistData } from "@/server/data/market";
import { useStockWindow } from "@/components/stock/window/StockWindowProvider";

const ACTIVE_LIST_KEY = "fwos.watchlist.active";

/** Index option chains one tap away, like Angel's "Options quick list". */
const OPTION_QUICK_LIST = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX"];

/** Shared state for the rail and the full Watchlist panel: active list, live ticks, edits. */
function useWatchlistState() {
  const stock = useStockWindow();
  const [data, setData] = useState<WatchlistData | null>(null);
  const listRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await read("loadWatchRail", listRef.current).catch(() => null);
    if (next) setData(next);
  }, []);

  useEffect(() => {
    try {
      listRef.current = localStorage.getItem(ACTIVE_LIST_KEY);
    } catch {
      listRef.current = null;
    }
    void refresh();
    // Ticks move prices; this slower reload picks up lists edited elsewhere.
    const timer = setInterval(() => document.visibilityState === "visible" && void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  useLive(["ticks"], (e) => {
    if (!e.q?.length) return;
    const ticks = new Map(e.q.map((t) => [t.k, t]));
    setData((d) =>
      d
        ? {
            ...d,
            watchlist: d.watchlist.map((w) => {
              const t = ticks.get(w.key);
              if (!t || (w.feedTime && Date.parse(w.feedTime) > t.t)) return w;
              return applyTick(w, t);
            }),
          }
        : d,
    );
  });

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

  const open = (w: WatchItemView) => stock.open({ symbol: w.symbol, exchange: w.exchange, token: w.token, name: w.name });
  const trade = (w: WatchItemView, side: "BUY" | "SELL") =>
    stock.open({ symbol: w.symbol, exchange: w.exchange, token: w.token, name: w.name }, { tab: "chart", side });

  return { data, refresh, switchList, open, trade, listRef };
}

/** The list itself (tabs, search, rows), in the narrow rail or as a full-width table. */
function WatchlistBody({ table = false }: { table?: boolean }) {
  const { data, refresh, switchList, open, trade, listRef } = useWatchlistState();
  if (!data) {
    return (
      <div className="space-y-2 p-4" aria-busy>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-raised" />
        ))}
      </div>
    );
  }
  return (
    <Watchlist
      table={table}
      items={data.watchlist}
      selectedKey={null}
      hasHoldings
      onSelect={open}
      onTrade={trade}
      onAdd={async (o) => {
        const r = await addToWatchlist(data.activeWatchlistId, o.exchange, o.token);
        if (r.watchlistId) listRef.current = r.watchlistId;
        await refresh();
        return r.error;
      }}
      onRemove={async (id) => {
        await removeFromWatchlist(id);
        await refresh();
      }}
      onAddHoldings={async () => {
        const r = await addHoldingsToWatchlist(data.activeWatchlistId);
        if (r.watchlistId) listRef.current = r.watchlistId;
        await refresh();
      }}
      lists={data.watchlists}
      activeListId={data.activeWatchlistId}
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
        await switchList(null);
      }}
    />
  );
}

function OptionsQuickList({ grid = false }: { grid?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(grid);
  return (
    <div className={grid ? "" : "border-t border-line"}>
      {!grid && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center justify-between px-4 py-3 text-[12.5px] font-semibold text-brand-blue hover:bg-raised"
        >
          Options quick list
          <Icon name={open ? "chevronDown" : "chevronRight"} size={16} />
        </button>
      )}
      {open && (
        <ul className={grid ? "flex flex-wrap gap-2" : "grid grid-cols-2 gap-1 px-3 pb-3"}>
          {OPTION_QUICK_LIST.map((u) => (
            <li key={u}>
              <button
                type="button"
                onClick={() => router.push(`${ROUTES.optionChain}?u=${u}`)}
                className="w-full rounded-lg bg-raised px-3 py-2 text-left text-[12.5px] font-medium text-ink hover:bg-brand-blue/10"
              >
                {u}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Angel-style watchlist that sits beside Holdings and the other portfolio
 * screens, as its own panel: named lists as tabs, search to add, live price
 * and change, quick Buy / Sell, and index option chains at the bottom.
 */
export function WatchlistRail({ onHide }: { onHide: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold text-ink">Watchlist</h2>
        <div className="flex items-center gap-1">
          <Link
            href={ROUTES.watchlist}
            prefetch={false}
            title="Open the full watchlist panel"
            className="rounded-full px-2 py-1 text-[12px] font-medium text-brand-blue hover:bg-raised"
          >
            Full view
          </Link>
          <button
            type="button"
            onClick={onHide}
            title="Hide watchlist"
            aria-label="Hide watchlist"
            className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink"
          >
            <Icon name="chevronLeft" size={16} />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <WatchlistBody />
      </div>
      <OptionsQuickList />
    </div>
  );
}

/** The Watchlist page: the same lists as the rail, with room for day range, volume and 52-week band. */
export function WatchlistBoard() {
  return (
    <div className="space-y-4">
      <section className="flex h-[calc(100vh-15rem)] min-h-[420px] flex-col overflow-hidden rounded-xl3 bg-card shadow-card ring-1 ring-line">
        <div className="min-h-0 flex-1 overflow-x-auto">
          <WatchlistBody table />
        </div>
      </section>
      <section className="rounded-xl3 bg-card p-4 shadow-card ring-1 ring-line">
        <h2 className="mb-3 text-[13px] font-semibold text-ink">Options quick list</h2>
        <OptionsQuickList grid />
      </section>
    </div>
  );
}
