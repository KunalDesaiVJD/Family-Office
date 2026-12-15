"use client";

import { Fragment, useMemo, useState } from "react";

import { pct, signed, tone } from "@/components/trading/terminal/format";
import { formatINR, formatNumber } from "@/lib/format";
import { stockHref } from "@/lib/portfolio/stockHref";
import { HoldingMenu } from "./HoldingMenu";
import { StockLink } from "./StockLink";
import { useStockWindow } from "./window/StockWindowProvider";

export interface FamilyHoldingInput {
  symbol: string;
  account: string;
  quantity: number;
  ltp: number;
  invested: number;
  current: number;
  dayPnl: number;
}

interface Group {
  key: string;
  label: string;
  sub: string;
  quantity: number;
  invested: number;
  current: number;
  dayPnl: number;
  ltp: number | null;
  href: string | null;
  children: FamilyHoldingInput[];
}

type View = "stock" | "member";
type SortKey = "label" | "current" | "pnl" | "pnlPct" | "dayPnl" | "share";

const pnlPct = (g: { invested: number; current: number }) => (g.invested ? ((g.current - g.invested) / g.invested) * 100 : 0);
const base = (s: string) => s.replace(/-(EQ|BE|BZ|SM|ST)$/i, "");

/**
 * The family's holdings as one sortable table, by stock or by member, each
 * row expanding to its accounts (or stocks). A stock row opens its Stock page.
 */
export function FamilyHoldingsTable({ rows }: { rows: FamilyHoldingInput[] }) {
  const [view, setView] = useState<View>("stock");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "current", desc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const stock = useStockWindow();

  const total = useMemo(() => {
    const invested = rows.reduce((t, r) => t + r.invested, 0);
    const current = rows.reduce((t, r) => t + r.current, 0);
    const dayPnl = rows.reduce((t, r) => t + r.dayPnl, 0);
    return { invested, current, dayPnl };
  }, [rows]);

  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const r of rows) {
      const key = view === "stock" ? base(r.symbol) : r.account;
      const g = map.get(key) ?? {
        key,
        label: key,
        sub: "",
        quantity: 0,
        invested: 0,
        current: 0,
        dayPnl: 0,
        ltp: view === "stock" ? r.ltp : null,
        href: view === "stock" ? stockHref(r.symbol) : null,
        children: [],
      };
      g.quantity += r.quantity;
      g.invested += r.invested;
      g.current += r.current;
      g.dayPnl += r.dayPnl;
      g.children.push(r);
      map.set(key, g);
    }
    for (const g of map.values()) {
      g.sub = view === "stock" ? `${g.children.length} ${g.children.length === 1 ? "account" : "accounts"}` : `${g.children.length} ${g.children.length === 1 ? "stock" : "stocks"}`;
      g.children.sort((a, b) => b.current - a.current);
    }
    const val = (g: Group): number | string =>
      sort.key === "label" ? g.label : sort.key === "pnl" ? g.current - g.invested : sort.key === "pnlPct" ? pnlPct(g) : sort.key === "dayPnl" ? g.dayPnl : g.current;
    return [...map.values()].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return sort.desc ? -c : c;
    });
  }, [rows, view, sort]);

  const th = (key: SortKey, label: string, right = true) => (
    <th className={`px-3 py-3 font-medium ${right ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "label" }))}
        className={`inline-flex items-center gap-1 hover:text-ink ${sort.key === key ? "text-ink" : ""}`}
      >
        {label}
        {sort.key === key && <span aria-hidden>{sort.desc ? "↓" : "↑"}</span>}
      </button>
    </th>
  );

  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <section className="overflow-hidden rounded-xl2 bg-card shadow-card">
      <div className="grid grid-cols-2 gap-px border-b border-line bg-line sm:grid-cols-4">
        {[
          ["Current value", formatINR(total.current), ""],
          ["Invested", formatINR(total.invested), ""],
          ["Overall gain", signed(total.current - total.invested), pct(pnlPct(total))],
          ["Today", signed(total.dayPnl), total.current - total.dayPnl ? pct((total.dayPnl / (total.current - total.dayPnl)) * 100) : ""],
        ].map(([k, v, sub], i) => (
          <div key={k} className="bg-card px-5 py-3.5">
            <div className="text-xs text-muted">{k}</div>
            <div className={`mt-1 text-[17px] font-semibold tabular-nums ${i >= 2 ? tone(i === 2 ? total.current - total.invested : total.dayPnl) : "text-ink"}`}>
              {v} {sub && <span className="text-[13px] font-medium">({sub})</span>}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="inline-flex shrink-0 gap-0.5 rounded-full bg-slate-900/[0.045] p-0.5 dark:bg-white/[0.05]" role="tablist" aria-label="Group holdings">
          {(["stock", "member"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => {
                setView(v);
                setOpen(new Set());
              }}
              className={`h-9 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold ${view === v ? "bg-card text-ink shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {v === "stock" ? "By stock" : "By member"}
            </button>
          ))}
        </div>
        <span className="min-w-0 truncate text-right text-xs text-muted">{groups.length} {view === "stock" ? "stocks" : "accounts"}<span className="hidden sm:inline"> · Angel prices</span></span>
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-line text-xs text-muted">
              <th className="w-10" />
              {th("label", view === "stock" ? "Stock" : "Account", false)}
              <th className="px-3 py-3 text-right font-medium">Qty</th>
              <th className="px-3 py-3 text-right font-medium">Avg cost</th>
              <th className="px-3 py-3 text-right font-medium">{view === "stock" ? "LTP" : ""}</th>
              {th("current", "Value")}
              {th("pnl", "Overall P&L")}
              {th("dayPnl", "Today")}
              {th("share", "% of family")}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {groups.length === 0 && (
              <tr>
                <td colSpan={9} className="px-5 py-12 text-center text-muted">No holdings synced from Angel yet.</td>
              </tr>
            )}
            {groups.map((g) => {
              const isOpen = open.has(g.key);
              const p = g.current - g.invested;
              return (
                <Fragment key={g.key}>
                  <tr className="border-b border-line/70 hover:bg-raised/50">
                    <td className="pl-3">
                      <button type="button" onClick={() => toggle(g.key)} aria-expanded={isOpen} aria-label={`Show ${g.label} by ${view === "stock" ? "account" : "stock"}`} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink">
                        <span className={`transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          {g.href ? (
                            <StockLink symbol={g.label}>{g.label}</StockLink>
                          ) : (
                            <span className="font-semibold text-ink">{g.label.split(" · ")[0]}</span>
                          )}
                          <div className="text-xs text-muted">{g.sub}</div>
                        </div>
                        {view === "stock" && <HoldingMenu symbol={g.label} />}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">{view === "stock" ? formatNumber(g.quantity) : ""}</td>
                    <td className="px-3 py-3 text-right">{view === "stock" && g.quantity ? formatNumber(g.invested / g.quantity, 2) : ""}</td>
                    <td className="px-3 py-3 text-right">{g.ltp ? formatNumber(g.ltp, 2) : ""}</td>
                    <td className="px-3 py-3 text-right font-medium text-ink">{formatINR(g.current)}</td>
                    <td className={`px-3 py-3 text-right ${tone(p)}`}>
                      {signed(p)}
                      <div className="text-xs">{pct(pnlPct(g))}</div>
                    </td>
                    <td className={`px-3 py-3 text-right ${tone(g.dayPnl)}`}>{signed(g.dayPnl)}</td>
                    <td className="px-5 py-3 text-right">
                      <div className="text-ink">{total.current ? `${((g.current / total.current) * 100).toFixed(1)}%` : "–"}</div>
                      <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08]">
                        <div className="h-full bg-brand-blue" style={{ width: `${total.current ? (g.current / total.current) * 100 : 0}%` }} />
                      </div>
                    </td>
                  </tr>
                  {isOpen &&
                    g.children.map((c, i) => (
                      <tr key={i} className="border-b border-line/50 bg-raised/40 text-[13px]">
                        <td />
                        <td className="px-3 py-2 pl-6">
                          {view === "member" ? (
                            <StockLink symbol={c.symbol} className="font-medium">{base(c.symbol)}</StockLink>
                          ) : (
                            <span className="text-ink">{c.account}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">{formatNumber(c.quantity)}</td>
                        <td className="px-3 py-2 text-right">{c.quantity ? formatNumber(c.invested / c.quantity, 2) : "–"}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(c.ltp, 2)}</td>
                        <td className="px-3 py-2 text-right">{formatINR(c.current)}</td>
                        <td className={`px-3 py-2 text-right ${tone(c.current - c.invested)}`}>{signed(c.current - c.invested)}</td>
                        <td className={`px-3 py-2 text-right ${tone(c.dayPnl)}`}>{signed(c.dayPnl)}</td>
                        <td />
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Phone: two-line cards */}
      <ul className="divide-y divide-line border-t border-line md:hidden">
        {groups.map((g) => {
          const p = g.current - g.invested;
          const body = (
            <>
              <div className="flex items-start justify-between gap-3">
                <span className="truncate text-[15px] font-semibold text-ink">{view === "stock" ? g.label : g.label.split(" · ")[0]}</span>
                <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">{formatINR(g.current)}</span>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-muted">
                <span className="min-w-0 truncate">
                  {view === "stock" ? `${formatNumber(g.quantity)} shares · ` : ""}
                  {g.sub}
                </span>
                <span className={`shrink-0 whitespace-nowrap tabular-nums ${tone(p)}`}>
                  {signed(p)} ({pct(pnlPct(g))})
                </span>
              </div>
            </>
          );
          return (
            <li key={g.key}>
              {g.href ? (
                <button type="button" onClick={() => stock.open({ symbol: g.label })} className="block w-full px-4 py-3 text-left active:bg-raised">{body}</button>
              ) : (
                <button type="button" onClick={() => toggle(g.key)} className="block w-full px-4 py-3 text-left active:bg-raised">
                  {body}
                  {open.has(g.key) && (
                    <span className="mt-2 block space-y-1">
                      {g.children.map((c, i) => (
                        <span key={i} className="flex justify-between text-xs">
                          <span className="text-ink">{base(c.symbol)} · {formatNumber(c.quantity)}</span>
                          <span className={`tabular-nums ${tone(c.current - c.invested)}`}>{formatINR(c.current)}</span>
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
