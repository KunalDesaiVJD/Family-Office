"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import type { LiveTopic } from "@api/live/notify";
import type { LiveTick } from "@/lib/market/smartStream";

export interface LiveEvent {
  topic: LiveTopic;
  ids?: string[];
  q?: LiveTick[];
  at: number;
}

type Listener = (e: LiveEvent) => void;

interface LiveBusClient {
  subscribe(topics: LiveTopic[] | "all", fn: Listener): () => void;
}

const LiveContext = createContext<LiveBusClient | null>(null);

// Server-rendered screens refresh themselves when one of these changes.
// Quotes tick every second, so screens that show prices subscribe to them
// directly (useLive) instead of reloading the whole page.
const PAGE_TOPICS: ReadonlySet<LiveTopic> = new Set(["resync", "orders", "trades", "holdings", "positions", "funds"]);
const PAGE_REFRESH_MIN_MS = 3_000;
const PAGE_REFRESH_BURST_MS = 600;

/**
 * One live connection per open portal (EventSource on /api/live). Screens
 * listen with useLive; every screen also refreshes in place when its data
 * changes on the office server, so nothing needs a manual reload.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const listeners = useRef(new Set<{ topics: Set<LiveTopic> | "all"; fn: Listener }>());
  const bus = useRef<LiveBusClient>({
    subscribe(topics, fn) {
      const entry = { topics: topics === "all" ? ("all" as const) : new Set(topics), fn };
      listeners.current.add(entry);
      return () => listeners.current.delete(entry);
    },
  });

  useEffect(() => {
    let lastRefresh = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    // The engine signals several topics at once (funds, holdings, positions
    // after each sync), so wait a moment and reload the screen once for the
    // whole burst: each reload crosses the tunnel.
    const refreshPage = () => {
      if (document.visibilityState !== "visible" || pending) return;
      const wait = Math.max(PAGE_REFRESH_BURST_MS, lastRefresh + PAGE_REFRESH_MIN_MS - Date.now());
      pending = setTimeout(() => {
        pending = null;
        lastRefresh = Date.now();
        router.refresh();
      }, wait);
    };

    const source = new EventSource("/api/live");
    // After a dropped connection (network, proxy timeout) the browser
    // reconnects by itself; catch up on anything missed meanwhile.
    let dropped = false;
    source.onerror = () => {
      dropped = true;
    };
    source.onopen = () => {
      if (dropped) {
        dropped = false;
        refreshPage();
      }
    };
    source.onmessage = (msg) => {
      let e: LiveEvent;
      try {
        e = JSON.parse(msg.data) as LiveEvent;
      } catch {
        return;
      }
      for (const l of listeners.current) {
        if (l.topics === "all" || l.topics.has(e.topic)) l.fn(e);
      }
      if (PAGE_TOPICS.has(e.topic)) refreshPage();
    };
    // Coming back to the tab: catch up once.
    const onVisible = () => {
      if (document.visibilityState === "visible") refreshPage();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      source.close();
      if (pending) clearTimeout(pending);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  return <LiveContext.Provider value={bus.current}>{children}</LiveContext.Provider>;
}

/** Run fn whenever one of the topics changes on the office server. */
export function useLive(topics: LiveTopic[] | "all", fn: Listener): void {
  const bus = useContext(LiveContext);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const key = topics === "all" ? "all" : [...topics].sort().join(",");
  useEffect(() => {
    if (!bus) return;
    return bus.subscribe(key === "all" ? "all" : (key.split(",") as LiveTopic[]), (e) => fnRef.current(e));
  }, [bus, key]);
}
