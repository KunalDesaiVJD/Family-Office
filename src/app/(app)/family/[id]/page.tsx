import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { StockLink } from "@/components/stock/StockLink";
import { ROUTES } from "@/config/routes";
import { formatCompactINR, formatDate, formatDateTime, formatINR, formatNumber, formatSignedCompactINR } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/trading/orderStatus";
import type { DbOrderStatus } from "@/lib/trading/angelRules";
import { requireSession } from "@/server/auth/session";
import { getMemberPage } from "@/server/data/memberView";

export const metadata: Metadata = { title: "Family member" };

const up = (n: number) => (n > 0 ? "text-up" : n < 0 ? "text-down" : "text-muted");
const th = "px-4 py-2.5 text-left text-xs font-medium text-muted";
const thr = `${th} text-right`;
const td = "px-4 py-3 tabular-nums";

/** One member: their Angel accounts, holdings, orders, policies and documents. */
export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  await requireSession();
  const { id } = await params;
  const page = await getMemberPage(id);
  if (!page) notFound();
  const { member: m, holdings, orders, policies, documents } = page;
  const invested = holdings.reduce((t, h) => t + h.invested, 0);
  const pnl = m.equity - invested;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Family Members"
        title={m.name}
        description={`${m.relationship === "huf" ? "HUF" : m.relationship.charAt(0).toUpperCase() + m.relationship.slice(1).replace(/_/g, " ")}${m.pan ? ` · PAN ${m.pan}` : ""}${m.governanceRole ? ` · ${m.governanceRole}` : ""}`}
        actions={
          <>
            <Button variant="outline" size="md" href={ROUTES.family}>All members</Button>
            <Button size="md" href={ROUTES.brokerTrade} leftIcon={<Icon name="chart" size={16} />}>Trade</Button>
          </>
        }
      />

      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="Summary">
        {[
          { label: "Value", value: formatCompactINR(m.value), sub: "Holdings plus Angel cash" },
          { label: "Holdings", value: formatCompactINR(m.equity), sub: invested ? `Overall ${formatSignedCompactINR(pnl)}` : "At last price", tone: invested ? up(pnl) : "" },
          { label: "Angel cash", value: formatCompactINR(m.cash), sub: `${m.accounts.length} ${m.accounts.length === 1 ? "account" : "accounts"}` },
          { label: "Today", value: formatSignedCompactINR(m.dayChange), sub: "Change on holdings", tone: up(m.dayChange) },
        ].map((t) => (
          <div key={t.label} className="rounded-xl3 bg-card p-4 shadow-card sm:p-5">
            <p className="text-xs text-muted">{t.label}</p>
            <p className={`mt-1 text-[22px] font-semibold tabular-nums ${t.label === "Today" ? t.tone : "text-ink"}`}>{t.value}</p>
            <p className={`text-xs ${t.label === "Holdings" && t.tone ? t.tone : "text-muted"}`}>{t.sub}</p>
          </div>
        ))}
      </section>

      <Card title="Angel accounts" description="Every order for these accounts is placed only from the office PC." padded={false}>
        {m.accounts.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted">No Angel account linked. Link one in Master Data, Broker Accounts.</p>
        ) : (
          <ul className="divide-y divide-line">
            {m.accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-ink">{a.clientCode}</span>
                  <span className="block text-xs text-muted">
                    {a.demat?.boId ? `Demat ${a.demat.boId} · ` : ""}
                    {a.lastSyncedAt ? `Synced ${formatDateTime(a.lastSyncedAt)}` : "Never synced"}
                    {a.pendingAuth ? " · login needed" : ""}
                  </span>
                </span>
                <span className="text-right text-[13px] tabular-nums">
                  <span className="block font-semibold text-ink">{formatCompactINR(a.cashBalance)}</span>
                  <span className="text-xs text-muted">cash</span>
                </span>
                <span className="flex gap-2">
                  <Button variant="ghost" size="sm" href={`${ROUTES.ledger}?a=${a.id}`}>Ledger</Button>
                  <Button variant="ghost" size="sm" href={`${ROUTES.orders}?tab=all&a=${a.id}`}>Orders</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Holdings" description={holdings.length ? `${holdings.length} ${holdings.length === 1 ? "share" : "shares"} at the last price` : undefined} padded={false}>
        {holdings.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted">No holdings in the last Angel sync.</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={th}>Stock</th>
                    <th className={thr}>Qty</th>
                    <th className={thr}>Avg cost</th>
                    <th className={thr}>Last price</th>
                    <th className={thr}>Value</th>
                    <th className={thr}>P&amp;L</th>
                    <th className={thr}>Today</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {holdings.map((h) => (
                    <tr key={h.key} className="hover:bg-raised">
                      <td className="px-4 py-3">
                        <StockLink symbol={h.symbol} />
                        <span className="block text-xs text-muted">{h.account.split("· ").pop()}</span>
                      </td>
                      <td className={`${td} text-right`}>{formatNumber(h.quantity)}</td>
                      <td className={`${td} text-right`}>{formatINR(h.avgPrice)}</td>
                      <td className={`${td} text-right`}>{h.ltp > 0 ? formatINR(h.ltp) : "–"}</td>
                      <td className={`${td} text-right font-semibold text-ink`}>{formatCompactINR(h.current)}</td>
                      <td className={`${td} text-right ${up(h.pnl)}`}>{formatSignedCompactINR(h.pnl)} <span className="text-xs">({h.pnlPct.toFixed(1)}%)</span></td>
                      <td className={`${td} text-right ${up(h.dayPnl)}`}>{h.dayPct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line md:hidden">
              {holdings.map((h) => (
                <li key={h.key} className="flex items-center justify-between gap-3 px-5 py-3">
                  <span className="min-w-0">
                    <StockLink symbol={h.symbol} />
                    <span className="block text-xs text-muted tabular-nums">{formatNumber(h.quantity)} × {formatINR(h.avgPrice)}</span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block font-semibold text-ink">{formatCompactINR(h.current)}</span>
                    <span className={`text-xs ${up(h.pnl)}`}>{formatSignedCompactINR(h.pnl)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card
          title="Recent orders"
          action={<Button variant="ghost" size="sm" href={`${ROUTES.orders}?tab=all`}>All orders</Button>}
          padded={false}
        >
          {orders.length === 0 ? (
            <p className="px-6 py-6 text-sm text-muted">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {orders.map((o) => {
                const st = ORDER_STATUS[o.status as DbOrderStatus];
                return (
                  <li key={o.id} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                    <span className={`w-10 shrink-0 text-xs font-semibold ${o.side === "BUY" ? "text-up" : "text-down"}`}>{o.side === "BUY" ? "Buy" : "Sell"}</span>
                    <span className="min-w-0 flex-1">
                      <StockLink symbol={o.symbol} />
                      <span className="block truncate text-xs text-muted tabular-nums">
                        {formatNumber(o.quantity)}{o.price ? ` @ ${formatINR(o.price)}` : ""} · {o.account} · {formatDateTime(o.at)}
                      </span>
                      {o.status === "REJECTED" && o.reason && <span className="block text-xs text-down">{o.reason}</span>}
                    </span>
                    <Badge tone={st?.tone ?? "neutral"}>{st?.label ?? o.status}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card
            title="Insurance"
            action={<Button variant="ghost" size="sm" href={ROUTES.insuranceVault}>Insurance Vault</Button>}
            padded={false}
          >
            {policies.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted">No policies recorded for {m.name}.</p>
            ) : (
              <ul className="divide-y divide-line">
                {policies.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
                    <span className="min-w-0">
                      <span className="block truncate text-[15px] font-semibold text-ink">{p.insurer}</span>
                      <span className="block text-xs text-muted">Premium {formatCompactINR(p.annualPremium)} due {formatDate(p.premiumDueDate)}</span>
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="block font-semibold text-ink">{formatCompactINR(p.sumAssured)}</span>
                      <span className="text-xs text-muted">cover</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card
            title="Documents"
            action={<Button variant="ghost" size="sm" href={ROUTES.documentVault}>Document Vault</Button>}
            padded={false}
          >
            {documents.length === 0 ? (
              <p className="px-6 py-6 text-sm text-muted">No documents filed under {m.name}.</p>
            ) : (
              <ul className="divide-y divide-line">
                {documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
                    <span className="min-w-0 truncate text-sm font-medium text-ink">{d.name}</span>
                    <span className="shrink-0 text-xs text-muted">{formatDate(d.uploadedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <p className="text-xs text-muted">
        Values use the same source as Home: holdings at the last Angel price plus Angel cash.{" "}
        <Link href={ROUTES.stockView} className="text-brand-blue">Family portfolio</Link>
      </p>
    </div>
  );
}
