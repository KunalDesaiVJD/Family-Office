import type { Metadata } from "next";
import Link from "next/link";

import { StockLink } from "@/components/stock/StockLink";
import { OrderActions } from "@/components/trading/terminal/OrderActions";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import { formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { PRODUCT_LABELS } from "@/lib/trading/angelRules";
import { ORDER_STATUS } from "@/lib/trading/orderStatus";
import { requireSession } from "@/server/auth/session";
import { getOrderBook, type OrderBookRow, type OrderTab } from "@/server/data/orderBook";

export const metadata: Metadata = { title: "Orders" };

const TABS: { key: OrderTab; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "executed", label: "Executed" },
  { key: "closed", label: "Rejected and cancelled" },
  { key: "all", label: "All" },
];

const SOURCE: Record<string, string> = { PORTAL: "Portal", BROKER: "Angel", SYSTEM: "Office PC" };
const price = (v: number | null) => (v === null || !v ? "–" : formatNumber(v, 2));
const statusLabel = (s: string) => ORDER_STATUS[s as keyof typeof ORDER_STATUS]?.label ?? s;

function Timeline({ row }: { row: OrderBookRow }) {
  if (row.events.length === 0) return null;
  return (
    <details className="mt-1.5 text-xs">
      <summary className="cursor-pointer select-none text-brand-blue dark:text-blue-300">Timeline ({row.events.length})</summary>
      <ol className="mt-2 space-y-1.5 border-l border-line pl-3">
        {row.events.map((e, i) => (
          <li key={i} className="text-muted">
            <span className="tabular-nums">{formatDateTime(e.at)}</span> · <span className="text-ink">{statusLabel(e.to)}</span> · {SOURCE[e.source] ?? e.source}
            {e.note && <div className="text-muted">{e.note}</div>}
          </li>
        ))}
      </ol>
    </details>
  );
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ tab?: string; a?: string }> }) {
  const { user } = await requireSession();
  const sp = await searchParams;
  const tab: OrderTab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as OrderTab) : "open";
  const book = await getOrderBook(tab, sp.a || undefined);
  const href = (patch: { tab?: string; a?: string }) => {
    const p = new URLSearchParams();
    const t = patch.tab ?? tab;
    const a = patch.a ?? sp.a ?? "";
    if (t !== "open") p.set("tab", t);
    if (a) p.set("a", a);
    const q = p.toString();
    return q ? `?${q}` : "?";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Orders"
        description="Every family account's orders from the last 30 days and any still open. Each order goes to Angel only from the office PC, after the pre-trade checks and approval rules."
        actions={<Button href={ROUTES.brokerTrade}>New order</Button>}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="fw-strip -mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label="Order status">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key })}
              scroll={false}
              aria-current={t.key === tab ? "page" : undefined}
              className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium ${t.key === tab ? "bg-brand-blue text-white" : "bg-raised text-ink hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.08]"}`}
            >
              {t.label}
              <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${t.key === tab ? "bg-white/20" : "bg-slate-900/[0.06] text-muted dark:bg-white/[0.08]"}`}>{book.counts[t.key]}</span>
            </Link>
          ))}
        </nav>
        <nav className="fw-strip -mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label="Account">
          <Link href={href({ a: "" })} scroll={false} className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] ${!sp.a ? "bg-ink text-surface" : "bg-raised text-muted"}`}>
            Every account
          </Link>
          {book.accounts.map((a) => (
            <Link key={a.id} href={href({ a: a.id })} scroll={false} className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] ${sp.a === a.id ? "bg-ink text-surface" : "bg-raised text-muted"}`}>
              {a.label.split(" · ")[0]}
            </Link>
          ))}
        </nav>
      </div>

      <Card padded={false}>
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-5 py-3 font-medium">Time</th>
                <th className="px-3 py-3 font-medium">Order</th>
                <th className="px-3 py-3 text-right font-medium">Qty (filled)</th>
                <th className="px-3 py-3 text-right font-medium">Limit / avg</th>
                <th className="px-3 py-3 text-right font-medium">Value</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {book.rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-muted">
                    {tab === "open" ? "No open orders. New orders start on the Trade screen or a Stock page." : "No orders here in the last 30 days."}
                  </td>
                </tr>
              )}
              {book.rows.map((o) => {
                const st = ORDER_STATUS[o.status];
                return (
                  <tr key={o.id} className="align-top hover:bg-raised/50">
                    <td className="whitespace-nowrap px-5 py-3 tabular-nums text-muted">{formatDateTime(o.createdAt)}</td>
                    <td className="px-3 py-3">
                      <span className={`font-semibold ${o.side === "BUY" ? "text-up" : "text-down"}`}>{o.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
                      <StockLink symbol={o.symbol} />
                      <div className="text-xs text-muted">
                        {o.account} · {PRODUCT_LABELS[o.productType] ?? o.productType}
                        {o.createdByName ? ` · by ${o.createdByName}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatNumber(o.quantity)}
                      {o.filledQuantity ? <span className="text-muted"> ({formatNumber(o.filledQuantity)})</span> : null}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {price(o.limitPrice)}
                      {o.averagePrice ? <span className="text-muted"> / {price(o.averagePrice)}</span> : null}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatINR(o.value)}</td>
                    <td className="max-w-[22rem] px-3 py-3">
                      <Badge tone={st.tone} dot>{st.label}</Badge>
                      {o.reason && <div className={`mt-1 text-xs ${o.status === "REJECTED" ? "text-down" : "text-muted"}`}>{o.reason}</div>}
                      <Timeline row={o} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <OrderActions row={o} userId={user.id} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <ul className="divide-y divide-line md:hidden">
          {book.rows.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">{tab === "open" ? "No open orders." : "No orders here in the last 30 days."}</li>}
          {book.rows.map((o) => {
            const st = ORDER_STATUS[o.status];
            return (
              <li key={o.id} className="space-y-1.5 px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-[15px]">
                    <span className={`font-semibold ${o.side === "BUY" ? "text-up" : "text-down"}`}>{o.side === "BUY" ? "Buy" : "Sell"}</span> <StockLink symbol={o.symbol} />
                    <div className="text-xs text-muted">
                      {o.account.split(" · ")[0]} · {formatNumber(o.quantity)}
                      {o.filledQuantity ? ` (${formatNumber(o.filledQuantity)} filled)` : ""} @ {price(o.limitPrice)}
                    </div>
                  </div>
                  <Badge tone={st.tone} dot>{st.label}</Badge>
                </div>
                {o.reason && <div className={`text-xs ${o.status === "REJECTED" ? "text-down" : "text-muted"}`}>{o.reason}</div>}
                <div className="flex items-center justify-between gap-3 text-xs text-muted">
                  <span className="tabular-nums">{formatDateTime(o.createdAt)}</span>
                </div>
                <Timeline row={o} />
                <OrderActions row={o} userId={user.id} />
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
