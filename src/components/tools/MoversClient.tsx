"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { Button, Card } from "@/components/ui";
import { fetchMovers } from "@/app/(app)/broker-hub/movers/actions";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { ExpiryBucket, MoverRow, MoversResult } from "@/lib/trading/engineRequests";
import type { EngineAnswer } from "@/server/trading/askEngine";

const EXPIRIES: { key: ExpiryBucket; label: string }[] = [
  { key: "NEAR", label: "Current month" },
  { key: "NEXT", label: "Next month" },
  { key: "FAR", label: "Far month" },
];

const compact = (n: number) => (Math.abs(n) >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : Math.abs(n) >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : formatNumber(n));

function MoverTable({ title, description, rows, show }: { title: string; description: string; rows: MoverRow[]; show: "price" | "oi" }) {
  return (
    <Card padded={false} title={title} description={description}>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted sm:px-6">Nothing reported by Angel.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-2 text-left">Contract</th>
                <th className="px-4 py-2 text-right">LTP</th>
                <th className="px-4 py-2 text-right">{show === "price" ? "Chg %" : "OI chg"}</th>
                <th className="px-4 py-2 text-right">OI</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 10).map((r) => {
                const v = show === "price" ? r.changePct : r.oiChange;
                return (
                  <tr key={`${r.symbol}-${r.token}`} className="border-b border-line/70">
                    <td className="px-4 py-2 font-medium text-ink">{r.symbol}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.ltp ? formatNumber(r.ltp, 2) : "–"}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${v >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                      {show === "price" ? `${v >= 0 ? "+" : ""}${formatNumber(v, 2)}%` : `${v >= 0 ? "+" : ""}${compact(v)}`}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.oi ? compact(r.oi) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function MoversClient() {
  const [expiry, setExpiry] = useState<ExpiryBucket>("NEAR");
  const [answer, setAnswer] = useState<EngineAnswer<MoversResult> | null>(null);
  const [loading, start] = useTransition();
  const load = useCallback(() => start(async () => setAnswer(await fetchMovers(expiry))), [expiry]);
  useEffect(load, [load]);

  const data = answer?.ok ? answer.result : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
          {EXPIRIES.map((e) => (
            <button
              key={e.key}
              type="button"
              onClick={() => setExpiry(e.key)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${expiry === e.key ? "bg-white text-ink shadow-sm" : "text-muted"}`}
            >
              {e.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          {data && <span>As at {formatDateTime(data.fetchedAt)}</span>}
          <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading}>{loading ? "Loading..." : "Refresh"}</Button>
        </div>
      </div>

      {answer && !answer.ok && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{answer.error}</p>}
      {!answer && <p className="text-sm text-muted">Asking the office PC for today&apos;s F&amp;O movers...</p>}

      {data && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <MoverTable title="Top price gainers" description="Futures up the most today" rows={data.priceGainers} show="price" />
            <MoverTable title="Top price losers" description="Futures down the most today" rows={data.priceLosers} show="price" />
            <MoverTable title="Open interest gainers" description="Biggest rise in open positions" rows={data.oiGainers} show="oi" />
            <MoverTable title="Open interest losers" description="Biggest fall in open positions" rows={data.oiLosers} show="oi" />
            <MoverTable title="Long build-up" description="Price up, open interest up" rows={data.longBuildUp} show="price" />
            <MoverTable title="Short build-up" description="Price down, open interest up" rows={data.shortBuildUp} show="price" />
            <MoverTable title="Short covering" description="Price up, open interest down" rows={data.shortCovering} show="price" />
            <MoverTable title="Long unwinding" description="Price down, open interest down" rows={data.longUnwinding} show="price" />
          </div>
          <Card padded={false} title="Put-call ratio" description="Put open interest divided by call open interest, by underlying. Above 1 leans bearish hedging; below 0.7 leans bullish.">
            <div className="grid gap-x-6 px-4 py-3 text-sm sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
              {[...data.pcr].sort((a, b) => b.pcr - a.pcr).slice(0, 60).map((p) => (
                <div key={p.symbol} className="flex justify-between border-b border-line/70 py-1.5">
                  <span className="text-ink">{p.symbol}</span>
                  <span className="tabular-nums font-medium">{formatNumber(p.pcr, 2)}</span>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
