"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

import { pct, signed, tone } from "@/components/trading/terminal/format";
import { ROUTES } from "@/config/routes";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { financialYearOf, isLongTerm, longTermFrom } from "@/lib/portfolio/holdingPeriod";
import { splitByTerm, type BuyLot } from "@/lib/portfolio/holdingLots";
import { stockHref } from "@/lib/portfolio/stockHref";
import { useLiveHoldings } from "@/lib/live/useLiveHoldings";
import { scopeParam, type Scope } from "@/lib/family/scope";
import type { AccountHolding, ExplorerMember, FamilyExplorerData } from "@/server/data/familyHoldings";

import { QuickOrder, type OrderAccount, type QuickOrderRequest, type Side } from "./QuickOrder";

type SortKey = "name" | "qty" | "value" | "invested" | "pnl" | "pnlPct" | "day" | "long" | "short" | "weight";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name (A to Z)" },
  { key: "value", label: "Current value" },
  { key: "qty", label: "Quantity" },
  { key: "invested", label: "Invested" },
  { key: "pnl", label: "Overall P&L" },
  { key: "pnlPct", label: "P&L %" },
  { key: "day", label: "Today's change" },
  { key: "long", label: "Long-term quantity" },
  { key: "short", label: "Short-term quantity" },
  { key: "weight", label: "% of holdings" },
];

const SORT_STORE = "fwos.family.sort";

interface Group {
  base: string;
  symbol: string;
  exchange: string;
  token: string;
  tickSize: number;
  ltp: number;
  qty: number;
  invested: number;
  current: number;
  dayPnl: number;
  longQty: number;
  shortQty: number;
  longGain: number;
  shortGain: number;
  unknownQty: number;
  nextLongTermOn: string | null;
  items: AccountHolding[];
}

const pnlPct = (g: { invested: number; current: number }) => (g.invested ? ((g.current - g.invested) / g.invested) * 100 : 0);
const relation = (r: string) => (r === "huf" ? "HUF" : r.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));

function isTyping(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName));
}

/**
 * The family as one list (whole family, each member, each Angel account) and
 * the holdings of whatever is chosen, with long-term and short-term quantity
 * for a sale on the chosen date, a sort menu and one-tap Buy / Sell / Exit.
 */
export function FamilyExplorer({ data, initialScope }: { data: FamilyExplorerData; initialScope: Scope }) {
  // Prices tick live from Angel through the office PC.
  const liveHoldings = useLiveHoldings(data.holdings);
  const [scope, setScope] = useState<Scope>(initialScope);
  const [saleDate, setSaleDate] = useState(data.today);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "value", desc: true });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState(0);
  const [order, setOrder] = useState<QuickOrderRequest | null>(null);
  const [listOpen, setListOpen] = useState(false);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SORT_STORE) ?? "null");
      if (s && SORTS.some((o) => o.key === s.key)) setSort({ key: s.key, desc: Boolean(s.desc) });
    } catch {
      /* ignore */
    }
  }, []);
  const changeSort = (next: { key: SortKey; desc: boolean }) => {
    setSort(next);
    localStorage.setItem(SORT_STORE, JSON.stringify(next));
  };

  const choose = (s: Scope) => {
    setScope(s);
    setOpen(new Set());
    setCursor(0);
    setListOpen(false);
    const url = new URL(window.location.href);
    const v = scopeParam(s);
    if (v) url.searchParams.set("v", v);
    else url.searchParams.delete("v");
    window.history.replaceState(null, "", url);
  };

  const accountLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const mem of data.members) for (const a of mem.accounts) m.set(a.id, `${mem.name} · ${a.clientCode}`);
    return m;
  }, [data.members]);

  const inScope = useCallback(
    (h: { accountId: string; memberId: string }) =>
      scope.kind === "family" ? true : scope.kind === "member" ? h.memberId === scope.id : h.accountId === scope.id,
    [scope],
  );

  const scopeAccounts = useMemo(() => {
    const all = data.members.flatMap((m) => m.accounts.map((a) => ({ ...a, memberId: m.id })));
    return all.filter((a) => inScope({ accountId: a.id, memberId: a.memberId }));
  }, [data.members, inScope]);

  const holdings = useMemo(() => liveHoldings.filter(inScope), [liveHoldings, inScope]);

  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const h of holdings) {
      const g =
        map.get(h.base) ??
        ({
          base: h.base,
          symbol: h.symbol,
          exchange: h.exchange,
          token: h.token,
          tickSize: h.tickSize,
          ltp: h.ltp,
          qty: 0,
          invested: 0,
          current: 0,
          dayPnl: 0,
          longQty: 0,
          shortQty: 0,
          longGain: 0,
          shortGain: 0,
          unknownQty: 0,
          nextLongTermOn: null,
          items: [],
        } as Group);
      const split = splitByTerm(h.lots, saleDate);
      g.qty += h.quantity;
      g.invested += h.invested;
      g.current += h.current;
      g.dayPnl += h.dayPnl;
      g.longQty += split.longQuantity;
      g.shortQty += split.shortQuantity;
      g.longGain += split.longQuantity * h.ltp - split.longCost;
      g.shortGain += split.shortQuantity * h.ltp - split.shortCost;
      g.unknownQty += h.unknownQuantity;
      if (split.nextLongTermOn && (!g.nextLongTermOn || split.nextLongTermOn < g.nextLongTermOn)) g.nextLongTermOn = split.nextLongTermOn;
      g.items.push(h);
      map.set(h.base, g);
    }
    const total = [...map.values()].reduce((t, g) => t + g.current, 0) || 1;
    const val = (g: Group): number | string => {
      switch (sort.key) {
        case "name":
          return g.base;
        case "qty":
          return g.qty;
        case "invested":
          return g.invested;
        case "pnl":
          return g.current - g.invested;
        case "pnlPct":
          return pnlPct(g);
        case "day":
          return g.dayPnl;
        case "long":
          return g.longQty;
        case "short":
          return g.shortQty;
        case "weight":
          return g.current / total;
        default:
          return g.current;
      }
    };
    return [...map.values()].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number);
      return sort.desc ? -c : c;
    });
  }, [holdings, saleDate, sort]);

  const totals = useMemo(() => {
    const t = { invested: 0, current: 0, day: 0, longQty: 0, shortQty: 0, longGain: 0, shortGain: 0, unknown: 0 };
    for (const g of groups) {
      t.invested += g.invested;
      t.current += g.current;
      t.day += g.dayPnl;
      t.longGain += g.longGain;
      t.shortGain += g.shortGain;
      t.unknown += g.unknownQty;
    }
    return t;
  }, [groups]);
  const cash = scopeAccounts.reduce((t, a) => t + a.cash, 0);

  const openOrder = useCallback(
    (g: Group, side: Side, exit = false) => {
      const accounts: OrderAccount[] = scopeAccounts.map((a) => ({
        id: a.id,
        label: accountLabel.get(a.id) ?? a.clientCode,
        holding: g.items.find((h) => h.accountId === a.id) ?? null,
      }));
      // Selling only makes sense from accounts that hold the stock.
      const usable = side === "SELL" ? accounts.filter((a) => a.holding) : accounts;
      setOrder({
        side,
        exit,
        base: g.base,
        symbol: g.symbol,
        exchange: g.exchange,
        token: g.token,
        tickSize: g.tickSize,
        ltp: g.ltp,
        scope: scope.kind,
        accounts: usable.length ? usable : accounts,
      });
    },
    [scopeAccounts, accountLabel, scope.kind],
  );

  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // Desktop keys, like a trading terminal: arrows pick a row, B / F1 buy,
  // S / F2 sell, X exits the position, Enter shows the lots.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (order || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const g = groups[Math.min(cursor, groups.length - 1)];
      const k = e.key;
      if (k === "ArrowDown" || k === "j") setCursor((c) => Math.min(c + 1, groups.length - 1));
      else if (k === "ArrowUp" || k === "k") setCursor((c) => Math.max(c - 1, 0));
      else if (!g) return;
      else if (k === "b" || k === "B" || k === "F1" || k === "+") openOrder(g, "BUY");
      else if (k === "s" || k === "S" || k === "F2" || k === "-") openOrder(g, "SELL");
      else if (k === "x" || k === "X") openOrder(g, "SELL", true);
      else if (k === "Enter") toggle(g.base);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [groups, cursor, order, openOrder]);

  const fy = financialYearOf(saleDate);
  const scopeName =
    scope.kind === "family"
      ? "Whole family"
      : scope.kind === "member"
        ? (data.members.find((m) => m.id === scope.id)?.name ?? "Member")
        : (accountLabel.get(scope.id) ?? "Account");
  const memberValue = (m: ExplorerMember) =>
    liveHoldings.filter((h) => h.memberId === m.id).reduce((t, h) => t + h.current, 0) + m.accounts.reduce((t, a) => t + a.cash, 0);
  const accountValue = (id: string, c: number) => liveHoldings.filter((h) => h.accountId === id).reduce((t, h) => t + h.current, 0) + c;
  const familyValue = liveHoldings.reduce((t, h) => t + h.current, 0) + data.members.reduce((t, m) => t + m.accounts.reduce((s, a) => s + a.cash, 0), 0);

  const isOn = (s: Scope) => s.kind === scope.kind && (s.kind === "family" || (scope.kind !== "family" && s.id === scope.id));
  const rowCls = (on: boolean) =>
    `flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${on ? "bg-brand-blue/10 text-brand-blue dark:bg-blue-400/15 dark:text-blue-300" : "text-ink hover:bg-raised"}`;

  const list = (
    <nav aria-label="Family list" className="space-y-1">
      <button type="button" onClick={() => choose({ kind: "family" })} className={rowCls(isOn({ kind: "family" }))} aria-current={isOn({ kind: "family" })}>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold">Whole family</span>
          <span className="block text-xs text-muted">
            {data.members.length} members · {data.members.reduce((t, m) => t + m.accounts.length, 0)} Angel accounts
          </span>
        </span>
        <span className="shrink-0 text-sm font-semibold tabular-nums">{formatINR(familyValue)}</span>
      </button>
      {data.members.map((m) => (
        <div key={m.id} className="border-t border-line pt-1">
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => choose({ kind: "member", id: m.id })} className={rowCls(isOn({ kind: "member", id: m.id }))} aria-current={isOn({ kind: "member", id: m.id })}>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{m.name}</span>
                <span className="block truncate text-xs text-muted">
                  {relation(m.relationship)}
                  {m.pan ? ` · PAN ${m.pan}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums">{m.accounts.length ? formatINR(memberValue(m)) : "No account"}</span>
            </button>
            <Link href={`${ROUTES.family}/${m.id}`} prefetch={false} title={`${m.name}: profile, orders, insurance and documents`} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink">
              <span aria-hidden>›</span>
              <span className="sr-only">Open {m.name}&apos;s profile</span>
            </Link>
          </div>
          {m.accounts.map((a) => (
            <button key={a.id} type="button" onClick={() => choose({ kind: "account", id: a.id })} className={`${rowCls(isOn({ kind: "account", id: a.id }))} pl-7`} aria-current={isOn({ kind: "account", id: a.id })}>
              <span className="text-[13px]">
                Angel {a.clientCode}
                {a.statementAsOf ? (
                  <span className="ml-1 text-xs text-amber-600">(statement {new Date(`${a.statementAsOf}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })})</span>
                ) : (
                  !a.live && <span className="ml-1 text-xs text-muted">(not synced)</span>
                )}
              </span>
              <span className="text-[13px] tabular-nums">{formatINR(accountValue(a.id, a.cash))}</span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );

  const lotRows = (g: Group) => {
    const rows: { account: string; lot: BuyLot | null; qty: number }[] = [];
    for (const h of g.items) {
      if (h.unknownQuantity > 0) rows.push({ account: accountLabel.get(h.accountId) ?? "", lot: null, qty: h.unknownQuantity });
      for (const l of [...h.lots].sort((a, b) => a.buyDate.localeCompare(b.buyDate))) rows.push({ account: accountLabel.get(h.accountId) ?? "", lot: l, qty: l.quantity });
    }
    return rows;
  };

  const LotTable = ({ g }: { g: Group }) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-[13px]">
        <thead>
          <tr className="text-xs text-muted">
            {scope.kind !== "account" && <th className="px-3 py-2 text-left font-medium">Account</th>}
            <th className="px-3 py-2 text-left font-medium">Bought on</th>
            <th className="px-3 py-2 text-right font-medium">Qty</th>
            <th className="px-3 py-2 text-right font-medium">Buy price</th>
            <th className="px-3 py-2 text-left font-medium">If sold {formatDate(saleDate)}</th>
            <th className="px-3 py-2 text-right font-medium">Gain at LTP</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {lotRows(g).map((r, i) => {
            const long = r.lot ? isLongTerm(r.lot.buyDate, saleDate) : null;
            const gain = r.lot ? r.qty * (g.ltp - r.lot.price) : null;
            return (
              <tr key={i} className="border-t border-line/60">
                {scope.kind !== "account" && <td className="px-3 py-2 text-ink">{r.account}</td>}
                <td className="px-3 py-2 text-ink">
                  {r.lot ? formatDate(r.lot.buyDate) : "Not on record"}
                  {r.lot?.source === "opening" && <span className="ml-1 text-xs text-muted">(opening)</span>}
                </td>
                <td className="px-3 py-2 text-right text-ink">{formatNumber(r.qty)}</td>
                <td className="px-3 py-2 text-right text-ink">{r.lot ? formatNumber(r.lot.price, 2) : "–"}</td>
                <td className="px-3 py-2">
                  {long === null ? (
                    <Link href={ROUTES.openingPositions} prefetch={false} className="font-medium text-warning hover:underline">
                      Add buy date
                    </Link>
                  ) : long ? (
                    <span className="font-medium text-up">Long-term</span>
                  ) : (
                    <span>
                      <span className="font-medium text-warning">Short-term</span>
                      <span className="text-xs text-muted"> · long-term from {formatDate(longTermFrom(r.lot!.buyDate))}</span>
                    </span>
                  )}
                </td>
                <td className={`px-3 py-2 text-right ${gain === null ? "text-muted" : tone(gain)}`}>{gain === null ? "–" : signed(gain)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const actionBtns = (g: Group, small = false) => (
    <span className="inline-flex gap-1">
      <button type="button" onClick={() => openOrder(g, "BUY")} className={`${small ? "h-8 px-3" : "h-7 px-2.5"} rounded-lg bg-up/15 text-xs font-bold text-up hover:bg-up hover:text-white`} title="Buy (B)">
        B
      </button>
      <button type="button" onClick={() => openOrder(g, "SELL")} className={`${small ? "h-8 px-3" : "h-7 px-2.5"} rounded-lg bg-down/15 text-xs font-bold text-down hover:bg-down hover:text-white`} title="Sell (S)">
        S
      </button>
      <button type="button" onClick={() => openOrder(g, "SELL", true)} className={`${small ? "h-8 px-3" : "h-7 px-2"} rounded-lg text-xs font-semibold text-muted ring-1 ring-line hover:text-ink`} title="Exit: sell all (X)">
        Exit
      </button>
    </span>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)]">
      {/* The family list: always visible on desktop, a drop-down on the phone. */}
      <aside className="min-w-0">
        <div className="rounded-xl3 bg-card p-2 shadow-card lg:sticky lg:top-20">
          <button type="button" onClick={() => setListOpen((o) => !o)} className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left lg:hidden" aria-expanded={listOpen}>
            <span>
              <span className="block text-xs text-muted">Showing</span>
              <span className="block text-[15px] font-semibold text-ink">{scopeName}</span>
            </span>
            <span className={`text-muted transition-transform ${listOpen ? "rotate-90" : ""}`} aria-hidden>
              ›
            </span>
          </button>
          <div className={`${listOpen ? "block" : "hidden"} border-t border-line pt-1 lg:block lg:border-0 lg:pt-0`}>{list}</div>
        </div>
      </aside>

      <section className="min-w-0 space-y-4">
        <div className="overflow-hidden rounded-xl3 bg-card shadow-card">
          <div className="flex flex-wrap items-end justify-between gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0">
              <p className="text-xs text-muted">{scope.kind === "family" ? "Consolidated" : scope.kind === "member" ? "Member, all their accounts" : "This Angel account only"}</p>
              <h2 className="truncate text-[20px] font-semibold text-ink">{scopeName}</h2>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              If sold on
              <input
                type="date"
                value={saleDate}
                min={data.today}
                onChange={(e) => e.target.value && setSaleDate(e.target.value)}
                className="h-9 rounded-lg bg-raised px-2 text-sm text-ink ring-1 ring-line"
              />
              <span className="rounded-full bg-raised px-2 py-1 font-semibold text-ink">FY {fy}</span>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-px border-t border-line bg-line sm:grid-cols-3">
            {[
              ["Holdings value", formatINR(totals.current), "text-ink"],
              ["Angel cash", formatINR(cash), "text-ink"],
              ["Invested", formatINR(totals.invested), "text-ink"],
              ["Overall P&L", `${signed(totals.current - totals.invested)}`, tone(totals.current - totals.invested)],
              ["Long-term gain if sold", signed(totals.longGain), tone(totals.longGain)],
              ["Short-term gain if sold", signed(totals.shortGain), tone(totals.shortGain)],
            ].map(([k, v, c]) => (
              <div key={k} className="min-w-0 bg-card px-4 py-3">
                <div className="truncate text-xs text-muted">{k}</div>
                <div className={`mt-0.5 truncate text-[15px] font-semibold tabular-nums ${c}`}>{v}</div>
              </div>
            ))}
          </div>
          {totals.unknown > 0 && (
            <p className="border-t border-line px-5 py-2.5 text-xs text-muted">
              {formatNumber(totals.unknown)} shares have no buy date on record (bought before our statements start), so their term is unknown.{" "}
              <Link href={ROUTES.openingPositions} prefetch={false} className="font-medium text-brand-blue hover:underline">
                Add their buy dates
              </Link>
            </p>
          )}
        </div>

        <div className="overflow-hidden rounded-xl3 bg-card shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <span className="text-sm font-semibold text-ink">
              {groups.length} {groups.length === 1 ? "stock" : "stocks"}
            </span>
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="fam-sort">
                Sort by
              </label>
              <select
                id="fam-sort"
                value={sort.key}
                onChange={(e) => {
                  const key = e.target.value as SortKey;
                  changeSort({ key, desc: key !== "name" });
                }}
                className="h-9 rounded-lg bg-raised px-2 text-sm text-ink ring-1 ring-line"
              >
                {SORTS.map((o) => (
                  <option key={o.key} value={o.key}>
                    Sort: {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => changeSort({ ...sort, desc: !sort.desc })}
                className="h-9 rounded-lg px-3 text-sm font-medium text-ink ring-1 ring-line hover:bg-raised"
                aria-label={sort.desc ? "Highest first, switch to lowest first" : "Lowest first, switch to highest first"}
              >
                {sort.key === "name" ? (sort.desc ? "Z to A" : "A to Z") : sort.desc ? "High to low" : "Low to high"}
              </button>
            </div>
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full whitespace-nowrap text-sm">
              <thead>
                <tr className="border-y border-line text-xs text-muted">
                  <th className="w-10" />
                  <th className="px-2 py-3 text-left font-medium">Stock</th>
                  <th className="hidden px-2 py-3 text-right font-medium 2xl:table-cell">Qty</th>
                  <th className="hidden px-2 py-3 text-right font-medium 2xl:table-cell">Avg / LTP</th>
                  <th className="px-2 py-3 text-right font-medium">Value</th>
                  <th className="px-2 py-3 text-right font-medium">P&amp;L</th>
                  <th className="px-2 py-3 text-right font-medium">Long-term</th>
                  <th className="px-2 py-3 text-right font-medium">Short-term</th>
                  <th className="py-3 pl-2 pr-4 text-right font-medium">Trade</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {groups.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-5 py-12 text-center text-muted">
                      No holdings synced from Angel for {scopeName.toLowerCase() === "whole family" ? "the family" : scopeName} yet.
                    </td>
                  </tr>
                )}
                {groups.map((g, i) => {
                  const isOpen = open.has(g.base);
                  const p = g.current - g.invested;
                  return (
                    <Fragment key={g.base}>
                      <tr onMouseEnter={() => setCursor(i)} className={`border-b border-line/70 ${cursor === i ? "bg-raised/60" : ""}`}>
                        <td className="pl-2">
                          <button type="button" onClick={() => toggle(g.base)} aria-expanded={isOpen} aria-label={`Show ${g.base} buy lots`} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink">
                            <span className={`transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
                          </button>
                        </td>
                        <td className="px-2 py-3">
                          <Link href={stockHref(g.symbol)} prefetch={false} className="font-semibold text-ink hover:text-brand-blue hover:underline">
                            {g.base}
                          </Link>
                          <div className="text-xs text-muted">
                            <span className="2xl:hidden">{formatNumber(g.qty)} shares · </span>
                            {scope.kind === "account" ? g.exchange : `${g.items.length} ${g.items.length === 1 ? "account" : "accounts"}`} · LTP {formatNumber(g.ltp, 2)}
                          </div>
                        </td>
                        <td className="hidden px-2 py-3 text-right text-ink 2xl:table-cell">{formatNumber(g.qty)}</td>
                        <td className="hidden px-2 py-3 text-right 2xl:table-cell">
                          <div className="text-muted">{g.qty ? formatNumber(g.invested / g.qty, 2) : "–"}</div>
                          <div className="text-ink">{formatNumber(g.ltp, 2)}</div>
                        </td>
                        <td className="px-2 py-3 text-right font-medium text-ink">{formatINR(g.current)}</td>
                        <td className={`px-2 py-3 text-right ${tone(p)}`}>
                          {signed(p)}
                          <div className="text-xs">{pct(pnlPct(g))}</div>
                        </td>
                        <td className="px-2 py-3 text-right">
                          <div className="font-medium text-ink">{formatNumber(g.longQty)}</div>
                          {g.longQty > 0 && <div className={`text-xs ${tone(g.longGain)}`}>{signed(g.longGain)}</div>}
                        </td>
                        <td className="px-2 py-3 text-right">
                          <div className="font-medium text-ink">{formatNumber(g.shortQty)}</div>
                          {g.nextLongTermOn ? (
                            <div className="text-xs text-muted">LT {formatDate(g.nextLongTermOn)}</div>
                          ) : g.unknownQty > 0 ? (
                            <div className="text-xs text-warning">{formatNumber(g.unknownQty)} no date</div>
                          ) : null}
                        </td>
                        <td className="py-3 pl-2 pr-4 text-right">{actionBtns(g)}</td>
                      </tr>
                      {isOpen && (
                        <tr className="border-b border-line/70 bg-raised/40">
                          <td />
                          <td colSpan={8} className="whitespace-normal px-3 py-2">
                            <LotTable g={g} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            {groups.length > 0 && (
              <p className="border-t border-line px-5 py-2.5 text-xs text-muted">
                Keys: ↑ ↓ pick a stock · B buy · S sell · X exit all · Enter shows buy dates. Long-term means held more than 12 months (Income-tax Act), counted to the sale date above.
              </p>
            )}
          </div>

          {/* Phone: cards with the same actions */}
          <ul className="divide-y divide-line border-t border-line md:hidden">
            {groups.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">No holdings synced from Angel yet.</li>}
            {groups.map((g) => {
              const p = g.current - g.invested;
              const isOpen = open.has(g.base);
              return (
                <li key={g.base} className="px-4 py-3">
                  <button type="button" onClick={() => toggle(g.base)} className="block w-full text-left" aria-expanded={isOpen}>
                    <span className="flex items-start justify-between gap-3">
                      <span className="truncate text-[15px] font-semibold text-ink">{g.base}</span>
                      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">{formatINR(g.current)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-3 text-xs text-muted">
                      <span>
                        {formatNumber(g.qty)} shares · LTP {formatNumber(g.ltp, 2)}
                      </span>
                      <span className={`tabular-nums ${tone(p)}`}>
                        {signed(p)} ({pct(pnlPct(g))})
                      </span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-3 text-xs">
                      <span className="text-up">Long-term {formatNumber(g.longQty)}</span>
                      <span className="text-warning">Short-term {formatNumber(g.shortQty)}</span>
                      {g.unknownQty > 0 && <span className="text-muted">No date {formatNumber(g.unknownQty)}</span>}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="mt-3 space-y-3">
                      <div className="-mx-4 bg-raised/40 px-1 py-1">
                        <LotTable g={g} />
                      </div>
                      <Link href={stockHref(g.symbol)} prefetch={false} className="text-xs font-medium text-brand-blue">
                        Open {g.base} chart and orders
                      </Link>
                    </div>
                  )}
                  <div className="mt-2.5">{actionBtns(g, true)}</div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <QuickOrder request={order} saleDate={saleDate} onClose={() => setOrder(null)} />
    </div>
  );
}
