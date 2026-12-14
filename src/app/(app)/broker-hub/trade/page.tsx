import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, EmptyState, PageHeader, type DataTableColumn } from "@/components/ui";
import { OrderTicket } from "@/components/trading/OrderTicket";
import { ROUTES } from "@/config/routes";
import { formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { PRODUCT_LABELS, type DbOrderStatus } from "@/lib/trading/angelRules";
import { requireSession } from "@/server/auth/session";
import { getTradingData, type TradeOrderRow } from "@/server/data/trading";
import { approveOrder, cancelOrder, rejectOrder, setLiveTrading } from "./actions";

export const metadata: Metadata = { title: "Trade" };

const STATUS: Record<DbOrderStatus, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "brand" }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_APPROVAL: { label: "Awaiting approval", tone: "warning" },
  QUEUED: { label: "Queued", tone: "info" },
  SUBMITTING: { label: "Sending", tone: "info" },
  PLACED: { label: "Open at Angel", tone: "brand" },
  PARTIALLY_FILLED: { label: "Part filled", tone: "brand" },
  EXECUTED: { label: "Executed", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

function ActionButtons({ row, userId }: { row: TradeOrderRow; userId: string }) {
  const id = <input type="hidden" name="orderId" value={row.id} />;
  if (row.status === "PENDING_APPROVAL") {
    const own = row.createdById === userId;
    return (
      <div className="flex justify-end gap-2">
        {!own && !row.approverIds.includes(userId) && (
          <form action={approveOrder}>
            {id}
            <Button size="sm" type="submit">Approve</Button>
          </form>
        )}
        <form action={rejectOrder}>
          {id}
          <Button size="sm" variant="outline" type="submit">{own ? "Withdraw" : "Decline"}</Button>
        </form>
      </div>
    );
  }
  if ((row.status === "QUEUED" || row.status === "PLACED" || row.status === "PARTIALLY_FILLED") && !row.cancelRequested) {
    return (
      <form action={cancelOrder} className="flex justify-end">
        {id}
        <Button size="sm" variant="outline" type="submit">Cancel</Button>
      </form>
    );
  }
  return null;
}

export default async function TradePage() {
  const [{ user }, data] = await Promise.all([requireSession(), getTradingData()]);
  const isAdmin = user.role === "family_admin";

  const columns: DataTableColumn<TradeOrderRow>[] = [
    { key: "createdAt", header: "Time", render: (v) => formatDateTime(String(v)) },
    { key: "account", header: "Account" },
    {
      key: "symbol",
      header: "Order",
      render: (_v, r) => (
        <div>
          <span className={r.side === "BUY" ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{r.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
          <span className="font-medium text-ink">{r.symbol}</span>
          <div className="text-xs text-muted">{r.exchange} · {PRODUCT_LABELS[r.productType] ?? r.productType}{r.createdByName ? ` · by ${r.createdByName}` : ""}</div>
        </div>
      ),
    },
    {
      key: "quantity",
      header: "Qty (filled)",
      align: "right",
      render: (_v, r) => `${formatNumber(r.quantity)}${r.filledQuantity ? ` (${formatNumber(r.filledQuantity)})` : ""}`,
    },
    {
      key: "limitPrice",
      header: "Limit / avg",
      align: "right",
      render: (_v, r) => `${r.limitPrice.toFixed(2)}${r.averagePrice ? ` / ${r.averagePrice.toFixed(2)}` : ""}`,
    },
    { key: "value", header: "Value", align: "right", render: (v) => formatINR(Number(v)) },
    {
      key: "status",
      header: "Status",
      render: (_v, r) => (
        <div className="max-w-xs">
          <Badge tone={STATUS[r.status].tone} dot>{STATUS[r.status].label}</Badge>
          {r.reason && <div className="mt-1 text-xs text-muted">{r.reason}</div>}
        </div>
      ),
    },
    { key: "id", header: "", align: "right", render: (_v, r) => <ActionButtons row={r} userId={user.id} /> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Trade"
        description="Limit orders for every family Angel account. Each order passes the Control Panel rules and is sent to Angel only by the office PC, from its static IP."
        actions={
          <Button variant="outline" href={ROUTES.brokerHub}>Back to Broker Hub</Button>
        }
      />

      <Card
        title="Live trading"
        action={
          isAdmin ? (
            <form action={setLiveTrading}>
              <input type="hidden" name="enabled" value={data.liveTrading ? "off" : "on"} />
              <Button type="submit" variant={data.liveTrading ? "outline" : "primary"} size="sm">
                {data.liveTrading ? "Switch off" : "Switch on"}
              </Button>
            </form>
          ) : (
            <Badge tone={data.liveTrading ? "success" : "neutral"}>{data.liveTrading ? "On" : "Off"}</Badge>
          )
        }
      >
        <p className="text-sm text-muted">
          {data.liveTrading
            ? "On. Approved orders are sent to Angel."
            : "Off. Orders can be entered and approved, but the office PC will not send them to Angel."}
        </p>
      </Card>

      <Card title="New order" description="Only limit orders, valid for the day. Orders entered outside market hours go to Angel as after-market orders.">
        {data.accounts.length === 0 ? (
          <EmptyState
            title="No Angel account is linked yet"
            description="On the office PC, add each account's Angel keys with deploy\windows\angel-vault.ps1. The account then appears here."
          />
        ) : !data.instrumentsLoaded ? (
          <EmptyState
            title="Instrument list not loaded yet"
            description="The office PC downloads Angel's symbol list when its Angel engine starts. Check back in a few minutes."
          />
        ) : (
          <OrderTicket accounts={data.accounts} />
        )}
      </Card>

      <Card title="Orders" description="Last 7 days, plus every order still open or waiting. Status updates from Angel every few seconds." padded={false}>
        <DataTable columns={columns} rows={data.orders} emptyMessage="No orders yet." />
      </Card>
    </div>
  );
}
