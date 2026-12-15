"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { cancelAlert, markAlertsSeen } from "@/app/(app)/broker-hub/alerts/actions";
import { useLive } from "@/lib/live/LiveProvider";
import { describeAlert } from "@/lib/market/priceAlerts";
import { stockHref } from "@/lib/portfolio/stockHref";
import type { AlertRow } from "@/server/data/priceAlerts";

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function symbolHref(a: AlertRow): string {
  return a.exchange === "NSE" || a.exchange === "BSE" ? stockHref(a.symbol) : `/broker-hub/trade?x=${encodeURIComponent(a.exchange)}&t=${encodeURIComponent(a.token)}`;
}

/** Active alerts with how far the price is from each level, then the history. */
export function AlertList({ alerts }: { alerts: AlertRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useLive(["alerts"], () => router.refresh());

  // Opening this page counts as seeing every triggered alert.
  const unseen = alerts.filter((a) => a.status === "TRIGGERED" && !a.seen).map((a) => a.id).join(",");
  useEffect(() => {
    if (unseen) void markAlertsSeen(unseen.split(","));
  }, [unseen]);

  const active = alerts.filter((a) => a.status === "ACTIVE");
  const history = alerts.filter((a) => a.status !== "ACTIVE");

  return (
    <div className="space-y-6">
      <section className="rounded-xl3 bg-card shadow-card">
        <header className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-semibold text-ink">Active</h2>
          <span className="text-xs text-muted">{active.length} watching</span>
        </header>
        {active.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">No active alerts. Set one on the left, or from any stock page.</p>
        ) : (
          <ul className="divide-y divide-line">
            {active.map((a) => {
              const gap = a.ltp ? ((a.price - a.ltp) / a.ltp) * 100 : null;
              return (
                <li key={a.id} className="flex items-center gap-3 px-5 py-3.5">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${a.condition === "ABOVE" ? "bg-up/15 text-up" : "bg-down/15 text-down"}`} aria-hidden>
                    {a.condition === "ABOVE" ? "↑" : "↓"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link href={symbolHref(a)} className="block truncate text-sm font-semibold text-ink hover:text-brand-blue">
                      {describeAlert(a.symbol, a.condition, a.price)}
                    </Link>
                    <p className="truncate text-xs text-muted">
                      {a.ltp ? `Last ${money(a.ltp)}${gap !== null ? ` · ${Math.abs(gap).toFixed(2)}% to go` : ""}` : "Waiting for the first price"}
                      {a.note ? ` · ${a.note}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => start(async () => { await cancelAlert(a.id); router.refresh(); })}
                    className="shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium text-muted ring-1 ring-line hover:text-ink disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {history.length > 0 && (
        <section className="rounded-xl3 bg-card shadow-card">
          <header className="border-b border-line px-5 py-4">
            <h2 className="text-[15px] font-semibold text-ink">History</h2>
          </header>
          <ul className="divide-y divide-line">
            {history.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <Link href={symbolHref(a)} className="block truncate text-sm font-medium text-ink hover:text-brand-blue">
                    {describeAlert(a.symbol, a.condition, a.price)}
                  </Link>
                  <p className="truncate text-xs text-muted">
                    {a.status === "TRIGGERED" && a.triggeredAt
                      ? `Went off ${when(a.triggeredAt)}${a.triggeredPrice ? ` at ${money(a.triggeredPrice)}` : ""}`
                      : `Cancelled · set ${when(a.createdAt)}`}
                    {a.note ? ` · ${a.note}` : ""}
                  </p>
                </div>
                <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${a.status === "TRIGGERED" ? "bg-brand-blue/15 text-brand-blue" : "bg-slate-500/10 text-muted"}`}>
                  {a.status === "TRIGGERED" ? "Triggered" : "Cancelled"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
