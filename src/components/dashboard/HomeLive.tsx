"use client";

import { stockHref } from "@/lib/portfolio/stockHref";
import Link from "next/link";
import { useState } from "react";

import { Icon, type IconName } from "@/components/icons";
import { FlashPrice } from "@/components/trading/terminal/FlashPrice";
import { pct, signed, tone } from "@/components/trading/terminal/format";
import { ROUTES } from "@/config/routes";
import { formatCompactINR, formatINR } from "@/lib/format";
import { useLive } from "@/lib/live/LiveProvider";
import { applyTick, type LiveTick } from "@/lib/market/smartStream";
import type { HoldingView, QuoteView, WatchItemView } from "@/server/data/market";

export interface HomeAccount {
  id: string;
  owner: string;
  clientCode: string;
  equity: number;
  cash: number;
}

interface Props {
  firstName: string;
  holdings: HoldingView[];
  watchlist: WatchItemView[];
  indices: QuoteView[];
  accounts: HomeAccount[];
  /** Listed equity plus broker cash from the last Angel sync. */
  syncedValue: number;
}

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function patchHolding(h: HoldingView, t: LiveTick): HoldingView {
  if (!(t.l > 0)) return h;
  const current = h.quantity * t.l;
  const prevClose = t.pc && t.pc > 0 ? t.pc : 0;
  return {
    ...h,
    ltp: t.l,
    current,
    pnl: current - h.invested,
    pnlPct: h.invested ? ((current - h.invested) / h.invested) * 100 : 0,
    dayPnl: prevClose ? h.quantity * (t.l - prevClose) : h.dayPnl,
    dayPct: prevClose ? ((t.l - prevClose) / prevClose) * 100 : h.dayPct,
  };
}

const actions: { label: string; href: string; icon: IconName }[] = [
  { label: "Trade", href: ROUTES.brokerTrade, icon: "chart" },
  { label: "Portfolio", href: ROUTES.stockView, icon: "pie" },
  { label: "Funds", href: ROUTES.fundsRegister, icon: "cash" },
  { label: "Approvals", href: ROUTES.workflowCentre, icon: "workflow" },
];

/** Home: family value moving with live Angel prices, quick actions, markets and watchlist. */
export function HomeLive({ firstName, holdings: initialHoldings, watchlist: initialWatch, indices: initialIdx, accounts, syncedValue }: Props) {
  const [holdings, setHoldings] = useState(initialHoldings);
  const [watch, setWatch] = useState(initialWatch);
  const [indices, setIndices] = useState(initialIdx);
  const [hello] = useState(greeting);

  useLive(["ticks"], (e) => {
    if (!e.q?.length) return;
    const ticks = new Map(e.q.map((t) => [t.k, t]));
    setHoldings((hs) => hs.map((h) => (ticks.has(h.key) ? patchHolding(h, ticks.get(h.key)!) : h)));
    setWatch((ws) => ws.map((w) => (ticks.has(w.key) ? applyTick(w, ticks.get(w.key)!) : w)));
    setIndices((qs) => qs.map((q) => (ticks.has(q.key) ? applyTick(q, ticks.get(q.key)!) : q)));
  });

  const cash = accounts.reduce((s, a) => s + a.cash, 0);
  const equity = holdings.reduce((s, h) => s + h.current, 0);
  const invested = holdings.reduce((s, h) => s + h.invested, 0);
  const day = holdings.reduce((s, h) => s + h.dayPnl, 0);
  const value = holdings.length ? equity + cash : syncedValue;
  const overall = equity - invested;
  const dayBase = equity - day;
  const movers = [...watch].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 6);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[13px] font-medium text-muted">{hello}{firstName ? `, ${firstName}` : ""}</p>
        <h1 className="text-display-sm font-semibold text-ink sm:text-display">Family wealth</h1>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-xl3 bg-gradient-to-br from-[#13284c] via-[#1e40af] to-[#0f766e] p-6 text-white shadow-float sm:p-8">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" aria-hidden />
          <p className="text-[13px] font-medium text-white/70">Family value</p>
          <p className="mt-2 text-[40px] font-semibold leading-[44px] tracking-[-0.03em] tabular-nums sm:text-[52px] sm:leading-[56px]">
            {formatCompactINR(value)}
          </p>
          <p className="mt-1 text-sm tabular-nums text-white/70">{formatINR(value)}</p>
          <div className="mt-5 flex flex-wrap gap-2 text-[13px] font-semibold tabular-nums">
            <span className={`rounded-full px-3 py-1 ${day >= 0 ? "bg-emerald-400/20 text-emerald-200" : "bg-red-400/20 text-red-200"}`}>
              Today {signed(day)} {dayBase > 0 ? `(${pct((day / dayBase) * 100)})` : ""}
            </span>
            <span className={`rounded-full px-3 py-1 ${overall >= 0 ? "bg-white/10 text-white" : "bg-red-400/20 text-red-200"}`}>
              Overall {signed(overall)} {invested > 0 ? `(${pct((overall / invested) * 100)})` : ""}
            </span>
          </div>
          <p className="mt-4 text-xs text-white/60">
            {holdings.length ? "Holdings at live Angel prices plus Angel cash." : "Listed equity plus Angel cash from the last sync."}
          </p>

          <div className="mt-6 grid grid-cols-4 gap-2 sm:max-w-md">
            {actions.map((a) => (
              <Link key={a.href} href={a.href} className="flex flex-col items-center gap-1.5 rounded-2xl bg-white/10 py-3 text-[12px] font-medium text-white transition hover:bg-white/15 active:scale-[0.97]">
                <Icon name={a.icon} size={20} />
                {a.label}
              </Link>
            ))}
          </div>
        </section>

        {/* Accounts */}
        <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">By account</h2>
            <Link href={ROUTES.stockView} className="text-[13px] font-medium text-brand-blue">Stock view</Link>
          </div>
          {accounts.length === 0 ? (
            <p className="py-6 text-sm text-muted">No Angel accounts linked yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {accounts.map((a) => {
                const live = holdings.filter((h) => h.account.endsWith(`· ${a.clientCode}`));
                const eq = live.length ? live.reduce((s, h) => s + h.current, 0) : a.equity;
                const total = eq + a.cash;
                return (
                  <li key={a.id} className="flex items-center gap-3 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-[13px] font-semibold text-brand-blue">
                      {a.owner.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px] font-semibold text-ink">{a.owner}</div>
                      <div className="text-xs text-muted">{a.clientCode} · cash {formatCompactINR(a.cash)}</div>
                    </div>
                    <div className="text-right text-[15px] font-semibold tabular-nums text-ink">{formatCompactINR(total)}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Markets and watchlist */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <h2 className="mb-3 text-[17px] font-semibold text-ink">Markets</h2>
          {indices.length === 0 ? (
            <p className="py-6 text-sm text-muted">Index prices arrive once the office PC is streaming from Angel.</p>
          ) : (
            <ul className="space-y-2">
              {indices.map((q) => (
                <li key={q.key} className="flex items-center justify-between rounded-2xl bg-raised px-4 py-3">
                  <span className="text-sm font-semibold text-ink">{q.symbol}</span>
                  <span className="text-right tabular-nums">
                    {(q.ltp ?? 0) > 0 ? (
                      <>
                        <span className="block text-[15px] font-semibold text-ink"><FlashPrice value={q.ltp} /></span>
                        <span className={`text-xs font-medium ${tone(q.change)}`}>{signed(q.change)} ({pct(q.changePct)})</span>
                      </>
                    ) : (
                      <span className="text-xs text-muted">Waiting for the feed</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">Watchlist movers</h2>
            <Link href={ROUTES.brokerTrade} className="text-[13px] font-medium text-brand-blue">Open trade</Link>
          </div>
          {movers.length === 0 ? (
            <p className="py-6 text-sm text-muted">Add symbols on the Trade screen to see them move here.</p>
          ) : (
            <ul className="divide-y divide-line">
              {movers.map((w) => (
                <li key={w.id}>
                  <Link href={stockHref(w.symbol)} prefetch={false} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold text-ink">{w.symbol}</span>
                      <span className="block truncate text-xs text-muted">{w.exchange} · {w.name}</span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block text-[15px] font-semibold text-ink"><FlashPrice value={w.ltp} /></span>
                      <span className={`inline-block rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${w.change > 0 ? "bg-up/15 text-up" : w.change < 0 ? "bg-down/15 text-down" : "bg-slate-500/10 text-muted"}`}>{pct(w.changePct)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
