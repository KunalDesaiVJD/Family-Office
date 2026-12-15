"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";

import { LEDGER_TYPE_LABEL, financialYear, monthOf, type LedgerEntryType } from "@/lib/ledger/statement";

interface Props {
  from: string;
  to: string;
  type: string;
  query: string;
  /** Last entry date, so "This FY" means the year the statements cover. */
  anchor: string;
  books: string[];
  book: string;
}

const chip = (on: boolean) =>
  `inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium transition-colors ${
    on ? "bg-brand-blue text-white" : "bg-raised text-ink hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08]"
  }`;
const input = "h-9 rounded-full border border-line bg-card px-3.5 text-[13px] text-ink focus:border-brand-blue/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/20";

/** Period presets, custom dates, entry type, search and book: all kept in the URL. */
export function LedgerFilters({ from, to, type, query, anchor, books, book }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(query);
  const [custom, setCustom] = useState(false);

  const go = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    next.delete("page");
    start(() => router.push(`?${next.toString()}`, { scroll: false }));
  };

  const fy = financialYear(anchor);
  const prevFy = financialYear(`${Number(fy.from.slice(0, 4)) - 1}-06-01`);
  const month = monthOf(anchor);
  const [y, m] = anchor.split("-").map(Number);
  const prevMonth = monthOf(`${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}-01`);
  const presets = [
    { ...fy, label: fy.label },
    { ...prevFy, label: prevFy.label },
    { label: "This month", ...month },
    { label: "Last month", ...prevMonth },
  ];
  const isPreset = presets.some((p) => p.from === from && p.to === to);

  return (
    <div className={`space-y-3 ${pending ? "opacity-70" : ""}`}>
      <div className="fw-strip -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {presets.map((p) => (
          <button key={p.label} type="button" className={chip(p.from === from && p.to === to)} onClick={() => go({ from: p.from, to: p.to })}>
            {p.label}
          </button>
        ))}
        <button type="button" className={chip(custom || !isPreset)} onClick={() => setCustom((c) => !c)}>
          Custom dates
        </button>
        {books.length > 1 &&
          books.map((b) => (
            <button key={b} type="button" className={chip(b === book)} onClick={() => go({ book: b })}>
              {b === "Combined" ? "Combined ledger" : b === "MTF" ? "Margin trading (MTF)" : b}
            </button>
          ))}
      </div>

      {(custom || !isPreset) && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            go({ from: String(f.get("from") ?? ""), to: String(f.get("to") ?? "") });
          }}
        >
          <label className="text-[13px] text-muted" htmlFor="lg-from">From</label>
          <input id="lg-from" name="from" type="date" defaultValue={from} className={input} />
          <label className="text-[13px] text-muted" htmlFor="lg-to">to</label>
          <input id="lg-to" name="to" type="date" defaultValue={to} className={input} />
          <button type="submit" className={chip(true)}>Show</button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Entry type" value={type} onChange={(e) => go({ type: e.target.value })} className={input}>
          <option value="">All entries</option>
          {(Object.keys(LEDGER_TYPE_LABEL) as LedgerEntryType[]).map((k) => (
            <option key={k} value={k}>{LEDGER_TYPE_LABEL[k]}</option>
          ))}
        </select>
        <form
          className="flex min-w-[12rem] flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q });
          }}
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search particulars, settlement no. or UTR"
            aria-label="Search the ledger"
            className={`${input} w-full`}
          />
        </form>
      </div>
    </div>
  );
}
