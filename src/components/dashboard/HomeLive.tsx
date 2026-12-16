"use client";

import { stockHref } from "@/lib/portfolio/stockHref";
import { baseSymbol } from "@/lib/portfolio/stockView";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { FlashPrice } from "@/components/trading/terminal/FlashPrice";
import { pct, signed, tone } from "@/components/trading/terminal/format";
import { ROUTES } from "@/config/routes";
import { formatCompactINR } from "@/lib/format";
import { useLive } from "@/lib/live/LiveProvider";
import { applyTick, type LiveTick } from "@/lib/market/smartStream";
import type { HoldingView, QuoteView, WatchItemView } from "@/server/data/market";

export interface HomeAccount {
  id: string;
  memberId: string;
  owner: string;
  clientCode: string;
  equity: number;
  cash: number;
  /** "statement": valued from Angel's latest statement (no live API login). */
  source?: "live" | "statement";
  /** Statement date (YYYY-MM-DD) when source is "statement". */
  asOf?: string;
}

interface Props {
  firstName: string;
  holdings: HoldingView[];
  watchlist: WatchItemView[];
  indices: QuoteView[];
  accounts: HomeAccount[];
  /** Listed equity plus broker cash from the last Angel sync. */
  /** "Needs your attention", rendered on the server and placed under the hero. */
  attention?: ReactNode;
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

/** "15 Dec 2026" */
export function shortDate(isoDay: string): string {
  return isoDay ? new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
}

function initials(name: string): string {
  return name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

interface MemberRow {
  key: string;
  memberId: string;
  owner: string;
  codes: string[];
  cash: number;
  total: number;
  day: number;
  live: boolean;
  /** Latest statement date when any of the member's accounts is valued from a statement. */
  statementAsOf: string;
}

/** One row per family member: all their Angel accounts at live prices plus cash. */
function groupMembers(accounts: HomeAccount[], holdings: HoldingView[]): MemberRow[] {
  const rows = new Map<string, MemberRow>();
  for (const a of accounts) {
    const key = a.memberId || a.owner;
    const live = holdings.filter((h) => h.account.endsWith(`· ${a.clientCode}`));
    const eq = live.length ? live.reduce((s, h) => s + h.current, 0) : a.equity;
    const day = live.reduce((s, h) => s + h.dayPnl, 0);
    const r = rows.get(key) ?? { key, memberId: a.memberId, owner: a.owner, codes: [], cash: 0, total: 0, day: 0, live: false, statementAsOf: "" };
    r.codes.push(a.clientCode);
    r.cash += a.cash;
    r.total += eq + a.cash;
    r.day += day;
    r.live ||= live.some((h) => h.source !== "statement");
    if (a.source === "statement" && a.asOf && a.asOf > r.statementAsOf) r.statementAsOf = a.asOf;
    rows.set(key, r);
  }
  return [...rows.values()].sort((x, y) => y.total - x.total);
}

/** Family holdings summed across accounts, largest first. */
function topHoldings(holdings: HoldingView[], n: number) {
  const by = new Map<string, { symbol: string; current: number; day: number; accounts: number }>();
  for (const h of holdings) {
    const symbol = baseSymbol(h.symbol);
    const r = by.get(symbol) ?? { symbol, current: 0, day: 0, accounts: 0 };
    r.current += h.current;
    r.day += h.dayPnl;
    r.accounts += 1;
    by.set(symbol, r);
  }
  return [...by.values()].sort((a, b) => b.current - a.current).slice(0, n);
}

/** Home: family members, attention items, markets and watchlist moving with live Angel prices. */
export function HomeLive({ firstName, holdings: initialHoldings, watchlist: initialWatch, indices: initialIdx, accounts, attention }: Props) {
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

  const equity = holdings.reduce((s, h) => s + h.current, 0);
  const members = groupMembers(accounts, holdings);
  const top = topHoldings(holdings, 6);
  const movers = [...watch].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 6);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[13px] font-medium text-muted">{hello}{firstName ? `, ${firstName}` : ""}</p>
        <h1 className="text-[1.5rem] font-semibold leading-8 text-ink sm:text-display">Family wealth</h1>
      </div>

        {/* Members */}
        <section className="min-w-0 rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">By member</h2>
            <Link href={ROUTES.family} className="text-[13px] font-medium text-brand-blue">All members</Link>
          </div>
          {members.length === 0 ? (
            <p className="py-6 text-sm text-muted">No Angel accounts linked yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {members.map((m) => (
                <li key={m.key}>
                  <Link href={m.memberId ? `${ROUTES.family}/${m.memberId}` : ROUTES.family} prefetch={false} className="flex items-center gap-3 py-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-[13px] font-semibold text-brand-blue">
                      {initials(m.owner)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-ink">{m.owner}</span>
                      <span className="block truncate text-xs text-muted">
                        {m.codes.join(", ")} · cash {formatCompactINR(m.cash)}
                      </span>
                    </span>
                    <span className="fw-num shrink-0 text-right">
                      <span className="block text-[15px] font-semibold text-ink">{formatCompactINR(m.total)}</span>
                      {m.live ? (
                        <span className={`text-xs font-medium ${tone(m.day)}`}>{m.day > 0 ? "+" : ""}{formatCompactINR(m.day)}</span>
                      ) : m.statementAsOf ? (
                        <span className="block text-xs font-medium text-amber-600">as on {shortDate(m.statementAsOf)} (statement)</span>
                      ) : (
                        <span className="text-xs text-muted">last sync</span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

      {attention}

      {/* Markets and watchlist */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <section className="min-w-0 rounded-xl3 bg-card p-5 shadow-card sm:p-6">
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

        <section className="min-w-0 rounded-xl3 bg-card p-5 shadow-card sm:p-6">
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
                    <span className="fw-num shrink-0 text-right">
                      <span className="block text-[15px] font-semibold text-ink"><FlashPrice value={w.ltp} /></span>
                      <span className={`inline-block rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${w.change > 0 ? "bg-up/15 text-up" : w.change < 0 ? "bg-down/15 text-down" : "bg-slate-500/10 text-muted"}`}>{pct(w.changePct)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-xl3 bg-card p-5 shadow-card sm:p-6 lg:col-span-2 xl:col-span-1">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">Top holdings</h2>
            <Link href={ROUTES.stockView} className="text-[13px] font-medium text-brand-blue">Portfolio</Link>
          </div>
          {top.length === 0 ? (
            <p className="py-6 text-sm text-muted">Holdings appear after the office PC syncs with Angel.</p>
          ) : (
            <ul className="divide-y divide-line">
              {top.map((h) => (
                <li key={h.symbol}>
                  <Link href={stockHref(h.symbol)} prefetch={false} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold text-ink">{h.symbol}</span>
                      <span className="block truncate text-xs text-muted">
                        {h.accounts} {h.accounts === 1 ? "account" : "accounts"} · {equity > 0 ? `${((h.current / equity) * 100).toFixed(1)}% of family` : ""}
                      </span>
                    </span>
                    <span className="fw-num shrink-0 text-right">
                      <span className="block text-[15px] font-semibold text-ink">{formatCompactINR(h.current)}</span>
                      <span className={`text-xs font-medium ${tone(h.day)}`}>{h.day > 0 ? "+" : ""}{formatCompactINR(h.day)}</span>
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
