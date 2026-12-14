import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, EmptyState, PageHeader, type BadgeTone, type DataTableColumn } from "@/components/ui";
import { GttForm } from "@/components/tools/GttForm";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { formatDateTime, formatNumber } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { listGttRules, listToolAccounts, type GttRow } from "@/server/data/tradingTools";
import { approveGtt, cancelGtt } from "./actions";

export const metadata: Metadata = { title: "GTT Orders" };

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  PENDING_APPROVAL: { label: "Awaiting approval", tone: "warning" },
  QUEUED: { label: "Queued", tone: "info" },
  ACTIVE: { label: "Active at Angel", tone: "brand" },
  TRIGGERED: { label: "Triggered", tone: "success" },
  CANCEL_REQUESTED: { label: "Cancelling", tone: "neutral" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  REJECTED: { label: "Rejected", tone: "danger" },
  EXPIRED: { label: "Expired", tone: "neutral" },
};

const LEG: Record<string, string> = { SINGLE: "Single", TARGET: "Target", STOP_LOSS: "Stop-loss" };

export default async function GttPage() {
  const [{ user }, accounts, rules] = await Promise.all([requireSession(), listToolAccounts(), listGttRules()]);

  const columns: DataTableColumn<GttRow>[] = [
    { key: "createdAt", header: "Created", render: (v) => formatDateTime(String(v)) },
    { key: "account", header: "Account" },
    {
      key: "symbol",
      header: "Rule",
      render: (_v, r) => (
        <div>
          <span className={r.side === "BUY" ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{r.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
          <span className="font-medium text-ink">{formatNumber(r.quantity)} {r.symbol}</span>
          <div className="text-xs text-muted">{LEG[r.leg] ?? r.leg}{r.ocoGroupId ? " (pair)" : ""}{r.createdByName ? ` · by ${r.createdByName}` : ""}</div>
        </div>
      ),
    },
    { key: "triggerPrice", header: "Trigger", align: "right", render: (v) => formatNumber(Number(v), 2) },
    { key: "limitPrice", header: "Limit", align: "right", render: (v) => formatNumber(Number(v), 2) },
    {
      key: "status",
      header: "Status",
      render: (_v, r) => (
        <div className="max-w-xs">
          <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>{STATUS[r.status]?.label ?? r.status}</Badge>
          {r.reason && <div className="mt-1 text-xs text-muted">{r.reason}</div>}
        </div>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (_v, r) => {
        const id = <input type="hidden" name="gttId" value={r.id} />;
        const own = r.createdById === user.id;
        return (
          <div className="flex justify-end gap-2">
            {r.status === "PENDING_APPROVAL" && !own && !r.approverIds.includes(user.id) && (
              <form action={approveGtt}>{id}<Button size="sm" type="submit">Approve</Button></form>
            )}
            {["PENDING_APPROVAL", "QUEUED", "ACTIVE"].includes(r.status) && (
              <form action={cancelGtt}>{id}<Button size="sm" variant="outline" type="submit">{r.status === "PENDING_APPROVAL" ? (own ? "Withdraw" : "Decline") : "Cancel"}</Button></form>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title="GTT Orders"
        description="Good-till-triggered rules held at Angel for up to a year: a single trigger, or a target and stop-loss pair where the office PC cancels the other leg once one triggers."
      />
      <TradingToolsNav active={ROUTES.gtt} />
      <Card title="New GTT" description="Goes through the same permissions and approval rules as an order.">
        {accounts.length ? <GttForm accounts={accounts} /> : <EmptyState title="No Angel account linked" description="Link an account's keys in the office vault first." />}
      </Card>
      <Card padded={false} title="Rules" description="Open rules, and everything from the last 30 days.">
        <DataTable columns={columns} rows={rules} emptyMessage="No GTT rules yet." />
      </Card>
    </div>
  );
}
