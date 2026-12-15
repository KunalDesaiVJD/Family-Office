"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  addHoldingsToWatchlist,
  addToWatchlist,
  createWatchlist,
  deleteWatchlist,
  loadWatchRail,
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

/**
 * Angel-style watchlist that sits beside Holdings and the other portfolio
 * screens: named lists as tabs, search to add, live price and change, quick
 * Buy / Sell, and index option chains at the bottom. Prices move with the
 * office PC's live tick stream.
 */
export function WatchlistRail({ onHide }: { onHide: () => void }) {
  const router = useRouter();
  const stock = useStockWindow();
  const [data, setData] = useState<WatchlistData | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const listRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const next = await loadWatchRail(listRef.current).catch(() => null);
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

  const switchList = async (id: string | null) => {
    listRef.current = id;
    try {
      if (id) localStorage.setItem(ACTIVE_LIST_KEY, id);
    } catch {
      // Private mode: the first list shows next time.
    }
    await refresh();
  };

  const open = (w: WatchItemView) => stock.open({ symbol: w.symbol, exchange: w.exchange, token: w.token, name: w.name });
  const trade = (w: WatchItemView, side: "BUY" | "SELL") =>
    stock.open({ symbol: w.symbol, exchange: w.exchange, token: w.token, name: w.name }, { tab: "chart", side });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold text-ink">Watchlist</h2>
        <div className="flex items-center gap-1">
          <Link href={ROUTES.brokerTrade} prefetch={false} className="rounded-full px-2 py-1 text-[12px] font-medium text-muted hover:bg-raised hover:text-ink">
            Terminal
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
        {data ? (
          <Watchlist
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
        ) : (
          <div className="space-y-2 p-4" aria-busy>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-raised" />
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-line">
        <button
          type="button"
          onClick={() => setOptionsOpen((o) => !o)}
          aria-expanded={optionsOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-[12.5px] font-semibold text-brand-blue hover:bg-raised"
        >
          Options quick list
          <Icon name={optionsOpen ? "chevronDown" : "chevronRight"} size={16} />
        </button>
        {optionsOpen && (
          <ul className="grid grid-cols-2 gap-1 px-3 pb-3">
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
    </div>
  );
}
