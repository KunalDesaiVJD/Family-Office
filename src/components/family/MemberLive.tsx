"use client";

import { Card } from "@/components/ui/Card";
import { HoldingMenu } from "@/components/stock/HoldingMenu";
import { StockLink } from "@/components/stock/StockLink";
import { formatINR, formatNumber, formatPreciseINR } from "@/lib/format";
import { useLiveHoldings } from "@/lib/live/useLiveHoldings";
import type { HoldingView } from "@/server/data/market";

const up = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted");
const signed = (n: number) => `${n > 0 ? "+" : ""}${formatPreciseINR(n)}`;
const th = "px-4 py-2.5 text-left text-xs font-medium text-muted";
const thr = `${th} text-right`;
const td = "px-4 py-3 tabular-nums";

/**
 * A member's summary tiles and holdings, re-priced live from Angel's stream
 * through the office PC. Each row shows its cost; the last row totals them.
 */
export function MemberLive({ holdings: initial, cash, accountCount }: { holdings: HoldingView[]; cash: number; accountCount: number }) {
  const holdings = useLiveHoldings(initial);
  const invested = holdings.reduce((t, h) => t + h.invested, 0);
  const current = holdings.reduce((t, h) => t + h.current, 0);
  const day = holdings.reduce((t, h) => t + h.dayPnl, 0);
  const pnl = current - invested;
  const pnlPct = invested ? (pnl / invested) * 100 : 0;
  const dayBase = current - day;

  const statementAsOf = holdings.filter((h) => h.source === "statement").map((h) => h.asOf ?? "").sort().at(-1) ?? "";
  return (
    <>
      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="Summary">
        {[
          { label: "Value", value: formatPreciseINR(current + cash), sub: "Holdings plus Angel cash", tone: "text-ink" },
          { label: "Holdings", value: formatPreciseINR(current), sub: `Cost ${formatPreciseINR(invested)}`, tone: "text-ink" },
          { label: "Overall P&L", value: signed(pnl), sub: `${pnlPct.toFixed(2)}% on cost`, tone: up(pnl) },
          { label: "Today", value: signed(day), sub: dayBase ? `${((day / dayBase) * 100).toFixed(2)}% · cash ${formatPreciseINR(cash)} in ${accountCount} ${accountCount === 1 ? "account" : "accounts"}` : "Change on holdings", tone: up(day) },
        ].map((t) => (
          <div key={t.label} className="min-w-0 rounded-xl3 bg-card p-3.5 shadow-card sm:p-5">
            <p className="text-xs text-muted">{t.label}</p>
            <p className={`fw-num mt-1 overflow-hidden text-ellipsis text-[clamp(0.9rem,4.3vw,1.25rem)] font-semibold sm:text-[20px] ${t.tone}`}>{t.value}</p>
            <p className="truncate text-xs text-muted">{t.sub}</p>
          </div>
        ))}
      </section>

      <Card
        title="Holdings"
        description={
          holdings.length
            ? `${holdings.length} ${holdings.length === 1 ? "share" : "shares"} · ${
                statementAsOf
                  ? `as on ${new Date(`${statementAsOf}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} (Angel statement, closing rate)${holdings.some((h) => h.source !== "statement") ? "; other accounts at live prices" : ""}`
                  : "live prices from Angel"
              }`
            : undefined
        }
        padded={false}
      >
        {holdings.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted">No holdings in the last Angel sync.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] whitespace-nowrap text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={th}>Stock</th>
                    <th className={thr}>Qty</th>
                    <th className={thr}>Avg cost</th>
                    <th className={thr}>Total cost</th>
                    <th className={thr}>Live price</th>
                    <th className={thr}>Value</th>
                    <th className={thr}>P&amp;L</th>
                    <th className={thr}>Today</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {holdings.map((h) => (
                    <tr key={h.key} className="hover:bg-raised">
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <StockLink symbol={h.symbol} />
                            <span className="block text-xs text-muted">{h.account.split("· ").pop()}</span>
                          </div>
                          <HoldingMenu symbol={h.symbol} exchange={h.exchange} token={h.token || undefined} />
                        </div>
                      </td>
                      <td className={`${td} text-right`}>{formatNumber(h.quantity)}</td>
                      <td className={`${td} text-right`}>{formatNumber(h.avgPrice, 2)}</td>
                      <td className={`${td} text-right`}>{formatPreciseINR(h.invested)}</td>
                      <td className={`${td} text-right`}>{h.ltp > 0 ? formatNumber(h.ltp, 2) : "–"}</td>
                      <td className={`${td} text-right font-semibold text-ink`}>{formatPreciseINR(h.current)}</td>
                      <td className={`${td} text-right ${up(h.pnl)}`}>
                        {signed(h.pnl)} <span className="block text-xs">{h.pnlPct.toFixed(1)}%</span>
                      </td>
                      <td className={`${td} text-right ${up(h.dayPnl)}`}>
                        {signed(h.dayPnl)} <span className="block text-xs">{h.dayPct.toFixed(2)}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-line font-semibold text-ink">
                  <tr>
                    <td className="px-4 py-3">Total</td>
                    <td />
                    <td />
                    <td className={`${td} text-right`}>{formatPreciseINR(invested)}</td>
                    <td />
                    <td className={`${td} text-right`}>{formatPreciseINR(current)}</td>
                    <td className={`${td} text-right ${up(pnl)}`}>
                      {signed(pnl)} <span className="text-xs">({pnlPct.toFixed(1)}%)</span>
                    </td>
                    <td className={`${td} text-right ${up(day)}`}>{signed(day)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {holdings.map((h) => (
                <li key={h.key} className="flex items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <StockLink symbol={h.symbol} />
                    <span className="block text-xs text-muted tabular-nums">
                      {formatNumber(h.quantity)} × {formatNumber(h.avgPrice, 2)} = {formatINR(h.invested)}
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block font-semibold text-ink">{formatPreciseINR(h.current)}</span>
                    <span className={`text-xs ${up(h.pnl)}`}>{signed(h.pnl)}</span>
                  </span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-3 bg-raised/50 px-5 py-3 font-semibold">
                <span className="text-ink">
                  Total
                  <span className="block text-xs font-normal text-muted tabular-nums">Cost {formatPreciseINR(invested)}</span>
                </span>
                <span className="text-right tabular-nums">
                  <span className="block text-ink">{formatPreciseINR(current)}</span>
                  <span className={`text-xs ${up(pnl)}`}>{signed(pnl)}</span>
                </span>
              </li>
            </ul>
          </>
        )}
      </Card>
    </>
  );
}
