"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { Button, Card, EmptyState, MetricCard } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StockLink } from "@/components/stock/StockLink";
import { ROUTES } from "@/config/routes";
import { formatDateTime, formatNumber } from "@/lib/format";
import { baseSymbol } from "@/lib/portfolio/stockView";
import type { ReconciliationException, ReconciliationRun } from "@/lib/portfolio/types";

interface Props {
  exceptions: ReconciliationException[];
  runs: ReconciliationRun[];
  lastRunAt: string;
}

type CauseKey = "no_opening" | "missing_sell" | "missing_buy" | "other";

interface Cause {
  label: string;
  explain: string;
  fixes: { label: string; href: string }[];
}

/** The likely cause of a quantity break, and the screens that fix it. */
const CAUSES: Record<CauseKey, Cause> = {
  no_opening: {
    label: "No buy in our books",
    explain: "Angel holds these shares but our books have no lot. Usually an opening position from before the portal, or a contract note not imported yet.",
    fixes: [
      { label: "Add opening lot", href: ROUTES.openingPositions },
      { label: "Import statement", href: ROUTES.taxImports },
    ],
  },
  missing_sell: {
    label: "Books hold more than Angel",
    explain: "A sale, transfer out or pledge at Angel is missing from our books. Import the contract note or ledger for that date.",
    fixes: [{ label: "Import statement", href: ROUTES.taxImports }],
  },
  missing_buy: {
    label: "Angel holds more than books",
    explain: "A buy is missing, or a bonus or split has not been applied yet. Import the contract note, or approve the corporate action.",
    fixes: [
      { label: "Import statement", href: ROUTES.taxImports },
      { label: "Corporate actions", href: ROUTES.workflowCentre },
    ],
  },
  other: {
    label: "Needs a look",
    explain: "The books and Angel disagree. Open the stock to compare trades and holdings.",
    fixes: [{ label: "Import statement", href: ROUTES.taxImports }],
  },
};

const num = (v: string | number | undefined): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

interface Row {
  e: ReconciliationException;
  angel: number;
  books: number;
  diff: number;
  cause: CauseKey;
}

function toRow(e: ReconciliationException): Row {
  // The engine stores Angel's quantity as expected and our books' as actual.
  const angel = num(e.expectedValue);
  const books = num(e.actualValue);
  const cause: CauseKey =
    e.exceptionType !== "HOLDING_QUANTITY_MISMATCH" ? "other" : books === 0 && angel > 0 ? "no_opening" : books > angel ? "missing_sell" : angel > books ? "missing_buy" : "other";
  return { e, angel, books, diff: angel - books, cause };
}

interface Group {
  symbol: string;
  rows: Row[];
  cause: CauseKey;
}

export function ReconciliationClient({ exceptions, lastRunAt }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cause, setCause] = useState<CauseKey | "all">("all");
  const [query, setQuery] = useState("");

  const open = useMemo(
    () => exceptions.filter((e) => e.status !== "Resolved" && e.status !== "Ignored").map(toRow),
    [exceptions],
  );

  const causeCounts = useMemo(() => {
    const c: Record<CauseKey, number> = { no_opening: 0, missing_sell: 0, missing_buy: 0, other: 0 };
    for (const r of open) c[r.cause] += 1;
    return c;
  }, [open]);

  const groups = useMemo(() => {
    const q = query.trim().toUpperCase();
    const by = new Map<string, Row[]>();
    for (const r of open) {
      if (cause !== "all" && r.cause !== cause) continue;
      const sym = baseSymbol(r.e.tradingSymbol ?? "—");
      if (q && !sym.includes(q) && !(r.e.accountOwner ?? "").toUpperCase().includes(q)) continue;
      by.set(sym, [...(by.get(sym) ?? []), r]);
    }
    const out: Group[] = [...by.entries()].map(([symbol, rows]) => {
      const causes = new Set(rows.map((r) => r.cause));
      return { symbol, rows: rows.sort((a, b) => (a.e.accountOwner ?? "").localeCompare(b.e.accountOwner ?? "")), cause: causes.size === 1 ? rows[0].cause : "other" };
    });
    return out.sort((a, b) => b.rows.length - a.rows.length || a.symbol.localeCompare(b.symbol));
  }, [open, cause, query]);

  const accounts = new Set(open.map((r) => r.e.brokerAccountId)).size;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <MetricCard label="Open breaks" value={formatNumber(open.length)} tone={open.length ? "warning" : "positive"} sublabel={`${groups.length} stocks · ${accounts} accounts`} icon={<Icon name="alert" size={18} />} />
        <MetricCard label="No buy in our books" value={formatNumber(causeCounts.no_opening)} tone={causeCounts.no_opening ? "warning" : "default"} sublabel="Add opening lots" icon={<Icon name="funds" size={18} />} />
        <MetricCard label="Missing sale or buy" value={formatNumber(causeCounts.missing_sell + causeCounts.missing_buy)} tone={causeCounts.missing_sell + causeCounts.missing_buy ? "warning" : "default"} sublabel="Import statements" icon={<Icon name="download" size={18} />} />
        <MetricCard label="Last checked" value={lastRunAt ? formatDateTime(lastRunAt) : "Not run"} sublabel="Against the last Angel sync" icon={<Icon name="sync" size={18} />} />
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4 sm:px-6">
          {([["all", "All", open.length], ...(Object.keys(CAUSES) as CauseKey[]).filter((k) => causeCounts[k]).map((k) => [k, CAUSES[k].label, causeCounts[k]])] as [CauseKey | "all", string, number][]).map(([k, label, n]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCause(k)}
              className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition ${cause === k ? "bg-brand-blue text-white" : "bg-raised text-muted hover:text-ink"}`}
            >
              {label} <span className="tabular-nums opacity-70">{n}</span>
            </button>
          ))}
          <span className="flex-1" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Stock or member"
            className="h-9 w-full rounded-xl border border-line bg-card px-3 text-sm text-ink placeholder:text-muted focus:border-brand-blue/40 focus:outline-none sm:w-56"
          />
          <Button variant="outline" size="sm" onClick={() => start(() => router.refresh())} disabled={pending} leftIcon={<Icon name="sync" size={14} />}>
            {pending ? "Checking" : "Re-run"}
          </Button>
        </div>

        {groups.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={open.length ? "Nothing matches." : "Books and Angel agree."}
              description={open.length ? "Clear the search or pick another cause." : `Every holding matches Angel's last sync. Checked ${lastRunAt ? formatDateTime(lastRunAt) : "on this visit"}.`}
              icon={<Icon name="check" size={22} />}
            />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {groups.map((g) => {
              const c = CAUSES[g.cause];
              return (
                <li key={g.symbol} className="px-5 py-5 sm:px-6">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2">
                        {g.symbol !== "—" ? <StockLink symbol={g.symbol} className="text-[17px]" /> : <span className="text-[17px] font-semibold text-ink">Unmapped</span>}
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-300">{c.label}</span>
                        <span className="text-xs text-muted">{g.rows.length} {g.rows.length === 1 ? "account" : "accounts"}</span>
                      </div>
                      <p className="mt-1 max-w-3xl text-sm text-muted">{c.explain}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {c.fixes.map((f, i) => (
                        <Button key={f.label} variant={i === 0 ? "primary" : "outline"} size="sm" href={f.href}>
                          {f.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[480px] text-sm">
                      <thead>
                        <tr className="text-xs text-muted">
                          <th className="py-1.5 pr-3 text-left font-medium">Account</th>
                          <th className="px-3 py-1.5 text-right font-medium">Our books</th>
                          <th className="px-3 py-1.5 text-right font-medium">Angel</th>
                          <th className="py-1.5 pl-3 text-right font-medium">Difference</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {g.rows.map((r) => (
                          <tr key={r.e.id}>
                            <td className="py-2 pr-3 text-ink">
                              {r.e.accountOwner ?? "—"} <span className="text-xs text-muted">{r.e.clientCode}</span>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-ink">{formatNumber(r.books)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-ink">{formatNumber(r.angel)}</td>
                            <td className={`py-2 pl-3 text-right font-semibold tabular-nums ${r.diff > 0 ? "text-up" : "text-down"}`}>
                              {r.diff > 0 ? "+" : ""}
                              {formatNumber(r.diff)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <p className="text-xs text-muted">
        Difference is Angel minus our books. The check runs on every visit against the last Angel sync; Re-run repeats it now.
      </p>
    </div>
  );
}
