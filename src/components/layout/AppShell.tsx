"use client";

import { usePathname } from "next/navigation";
import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { MobileTabBar } from "./MobileTabBar";
import { NavPrefetcher } from "./NavPrefetcher";
import { CommandPalette } from "./CommandPalette";
import { AlertToaster } from "@/components/alerts/AlertToaster";
import { Icon } from "@/components/icons";
import { StockWindowProvider } from "@/components/stock/window/StockWindowProvider";
import { WatchlistRail } from "@/components/trading/watchlist/WatchlistRail";

interface AppShellProps {
  children: ReactNode;
}

/** Screens that show the watchlist beside them on wide screens, like Angel's portfolio pages. */
const RAIL_PATHS = [/^\/dashboard$/, /^\/broker-hub$/, /^\/broker-hub\/(stock|orders|gtt|alerts|baskets|movers|ledger)$/, /^\/family(\/.*)?$/, /^\/funds-register$/];

const HIDE_KEY = "fwos.watchrail.hidden";
const listeners = new Set<() => void>();
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === "1";
  } catch {
    return false;
  }
}
function setHidden(v: boolean) {
  try {
    localStorage.setItem(HIDE_KEY, v ? "1" : "0");
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
  listeners.forEach((l) => l());
}
function useRailHidden(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readHidden,
    () => false,
  );
}

/**
 * Application shell: fixed dark sidebar + sticky topbar + scrollable content,
 * the watchlist beside portfolio screens on wide displays, and the stock
 * window that opens from any symbol.
 */
export function AppShell({ children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname() ?? "";
  const hidden = useRailHidden();
  const railPage = RAIL_PATHS.some((r) => r.test(pathname));
  const rail = railPage && !hidden;
  const hide = useCallback(() => setHidden(true), []);

  return (
    <StockWindowProvider>
      <div className="min-h-screen bg-surface">
        <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

        {rail && (
          <aside aria-label="Watchlist" className="fixed bottom-3 left-[calc(16rem+12px)] top-3 z-20 hidden w-[300px] overflow-hidden rounded-xl3 bg-card shadow-card ring-1 ring-line xl:block">
            <WatchlistRail onHide={hide} />
          </aside>
        )}

        <div className={rail ? "lg:pl-64 xl:pl-[calc(16rem+324px)]" : "lg:pl-64"}>
          <Topbar onMenuClick={() => setMobileOpen(true)} onSearchClick={() => setSearchOpen(true)} />
          {railPage && hidden && (
            <button
              type="button"
              onClick={() => setHidden(false)}
              className="fixed left-[calc(16rem+8px)] top-20 z-20 hidden items-center gap-1 rounded-full bg-card px-3 py-1.5 text-[12px] font-semibold text-brand-blue shadow-soft ring-1 ring-line hover:bg-raised xl:flex"
            >
              Show watchlist <Icon name="chevronRight" size={14} />
            </button>
          )}
          {/* Bottom padding clears the phone tab bar and the home indicator. */}
          <main className="mx-auto w-full max-w-content px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-7 sm:px-8 lg:px-12 lg:pb-16 lg:pt-10">
            <div className="animate-fade-up">{children}</div>
          </main>
        </div>

        <MobileTabBar onMoreClick={() => setMobileOpen(true)} />
        <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
        <AlertToaster />
        <NavPrefetcher />
      </div>
    </StockWindowProvider>
  );
}
