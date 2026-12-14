"use client";

import { useEffect, useState } from "react";

import { marketClosedReason } from "@/lib/trading/angelRules";

const clock = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** India time, ticking each second, with the NSE market open / closed state. */
export function MarketClock() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return <span className="h-9 w-[150px]" aria-hidden />;
  const open = marketClosedReason("NSE", now) === null;
  return (
    <span className="flex h-9 items-center gap-2 rounded-full bg-slate-900/[0.045] px-3 text-[12.5px] font-medium tabular-nums text-muted">
      <span className={`h-1.5 w-1.5 rounded-full ${open ? "bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]" : "bg-slate-400"}`} />
      <span className="text-ink">{open ? "Market open" : "Market closed"}</span>
      <span>{clock.format(now)} IST</span>
    </span>
  );
}
