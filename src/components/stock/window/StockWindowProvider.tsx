"use client";

import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { StockRef } from "@/app/(app)/broker-hub/stock/windowActions";
import { Portal } from "@/components/ui/Portal";

export type StockTab = "chart" | "overview" | "fundamentals" | "family" | "news" | "orders";

/** What to do as the window opens: a tab, and optionally an order, GTT, depth or alert panel. */
export interface OpenOptions {
  tab?: StockTab;
  side?: "BUY" | "SELL";
  panel?: "gtt" | "depth" | "alert" | "breakup" | "dividends" | "tax";
}

interface Ctx {
  open: (ref: StockRef, opts?: OpenOptions) => void;
  close: () => void;
}

const StockWindowContext = createContext<Ctx | null>(null);

// The chart library loads only when a stock is first opened.
const StockWindow = dynamic(() => import("./StockWindow").then((m) => m.StockWindow), { ssr: false });

/**
 * One stock window for the whole app: tap a symbol anywhere (holdings,
 * watchlist, orders, tax) and it opens over the page, like Angel's stock
 * details, with the family's own holding alongside.
 */
export function StockWindowProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ ref: StockRef; opts: OpenOptions; n: number } | null>(null);
  const open = useCallback((ref: StockRef, opts: OpenOptions = {}) => setCurrent((c) => ({ ref, opts, n: (c?.n ?? 0) + 1 })), []);
  const close = useCallback(() => setCurrent(null), []);
  const value = useMemo(() => ({ open, close }), [open, close]);
  return (
    <StockWindowContext.Provider value={value}>
      {children}
      {current && (
        <Portal>
          <StockWindow key={current.n} stock={current.ref} options={current.opts} onClose={close} />
        </Portal>
      )}
    </StockWindowContext.Provider>
  );
}

/** Open a stock's window. Outside the app shell (login screens) it falls back to the Stock page. */
export function useStockWindow(): Ctx {
  const ctx = useContext(StockWindowContext);
  return (
    ctx ?? {
      open: (ref) => {
        window.location.href = `/broker-hub/stock?s=${encodeURIComponent(ref.symbol)}`;
      },
      close: () => undefined,
    }
  );
}
