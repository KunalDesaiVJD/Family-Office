import type { Metadata } from "next";

import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { AddLegForm, CreateBasketForm, EstimatePanel, SubmitBasketButton } from "@/components/tools/BasketTools";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { PRODUCT_LABELS } from "@/lib/trading/angelRules";
import { requireSession } from "@/server/auth/session";
import { listBaskets, listToolAccounts } from "@/server/data/tradingTools";
import { deleteBasket, removeBasketLeg } from "./actions";

export const metadata: Metadata = { title: "Baskets" };

export default async function BasketsPage() {
  await requireSession();
  const [accounts, baskets] = await Promise.all([listToolAccounts(), listBaskets()]);
  const labels = Object.fromEntries(accounts.map((a) => [a.id, a.label]));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title="Baskets"
        description="Group up to 25 limit orders, across any family accounts, check the margin and charges Angel will ask for, then send them together. Each order still passes its own permission and approval checks."
      />
      <TradingToolsNav active={ROUTES.baskets} />
      <Card title="New basket">
        <CreateBasketForm />
      </Card>

      {baskets.length === 0 && <EmptyState title="No baskets yet" description="Create one above, or add options from the Option Chain." />}

      {baskets.map((b) => (
        <Card
          key={b.id}
          title={b.name}
          description={`${b.legs.length} order${b.legs.length === 1 ? "" : "s"} · value ${formatINR(b.value)}${b.createdByName ? ` · by ${b.createdByName}` : ""} · ${b.submittedAt ? `sent ${formatDateTime(b.submittedAt)}` : `created ${formatDateTime(b.createdAt)}`}`}
          action={
            b.status === "DRAFT" ? (
              <form action={deleteBasket}>
                <input type="hidden" name="basketId" value={b.id} />
                <Button size="sm" variant="ghost" type="submit">Delete</Button>
              </form>
            ) : (
              <Badge tone="success">Sent</Badge>
            )
          }
        >
          <div className="space-y-4">
            {b.legs.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                      <th className="px-2 py-2 text-left">Account</th>
                      <th className="px-2 py-2 text-left">Order</th>
                      <th className="px-2 py-2 text-right">Qty</th>
                      <th className="px-2 py-2 text-right">Limit</th>
                      <th className="px-2 py-2 text-right">Value</th>
                      <th className="px-2 py-2 text-left">{b.status === "DRAFT" ? "" : "Order status"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.legs.map((l) => (
                      <tr key={l.id} className="border-b border-line/70">
                        <td className="px-2 py-2 text-muted">{l.account}</td>
                        <td className="px-2 py-2">
                          <span className={l.side === "BUY" ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{l.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
                          <span className="font-medium text-ink">{l.symbol}</span>
                          <div className="text-xs text-muted">{l.exchange} · {PRODUCT_LABELS[l.productType] ?? l.productType}</div>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(l.quantity)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatNumber(l.limitPrice, 2)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatINR(l.value)}</td>
                        <td className="px-2 py-2">
                          {b.status === "DRAFT" ? (
                            <form action={removeBasketLeg} className="flex justify-end">
                              <input type="hidden" name="legId" value={l.id} />
                              <Button size="sm" variant="ghost" type="submit">Remove</Button>
                            </form>
                          ) : l.orderStatus ? (
                            <div>
                              <Badge tone="info">{l.orderStatus.replace(/_/g, " ").toLowerCase()}</Badge>
                              {l.orderReason && <div className="mt-1 max-w-xs text-xs text-muted">{l.orderReason}</div>}
                            </div>
                          ) : (
                            <Badge tone="danger">not accepted</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {b.status === "DRAFT" && (
              <>
                {accounts.length > 0 && <AddLegForm basketId={b.id} accounts={accounts} />}
                <div className="flex flex-wrap items-start justify-between gap-4 border-t border-line pt-4">
                  <EstimatePanel basketId={b.id} accountLabels={labels} />
                  <SubmitBasketButton basketId={b.id} count={b.legs.length} />
                </div>
              </>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
