import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, MetricCard, PageHeader } from "@/components/ui";
import type { BadgeTone, DataTableColumn } from "@/components/ui";
import { OpeningPositionsForm } from "@/components/opening/OpeningPositionsForm";
import { ROUTES } from "@/config/routes";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { getOpeningData, type OpeningPositionRow, type OpeningStatus } from "@/server/data/openingPositions";
import { approveOpeningPositions, deleteOpeningPosition, startFromAngelHoldings, updateOpeningPosition } from "./actions";

export const metadata: Metadata = { title: "Opening Positions" };

const STATUS: Record<OpeningStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  locked: { label: "Locked", tone: "neutral" },
};

const small = "h-8 rounded-md border border-line bg-white px-2 text-xs text-ink focus:border-brand-blue focus:outline-none";

const columns: DataTableColumn<OpeningPositionRow>[] = [
  { key: "account", header: "Account" },
  {
    key: "symbol",
    header: "Symbol",
    render: (_, r) => (
      <div>
        <span className="font-medium">{r.symbol}</span>
        {r.isin && <p className="text-xs text-muted">{r.isin}</p>}
      </div>
    ),
  },
  {
    key: "quantity",
    header: "Lot (qty · cost · date bought)",
    render: (_, r) =>
      r.status === "draft" ? (
        <form action={updateOpeningPosition} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={r.id} />
          <input name="quantity" type="number" step="any" min="0" defaultValue={r.quantity} aria-label="Quantity" className={`${small} w-24`} />
          <input name="costPerUnit" type="number" step="any" min="0" defaultValue={r.costPerUnit} aria-label="Cost per unit" className={`${small} w-28`} />
          <input name="acquiredOn" type="date" max={r.asOfDate} defaultValue={r.acquiredOn} aria-label="Date bought" className={`${small} w-36`} />
          <button type="submit" className="text-xs font-medium text-brand-blue hover:underline">Save</button>
        </form>
      ) : (
        <span>
          {formatNumber(r.quantity, 4)} @ {formatINR(r.costPerUnit)} on {formatDate(r.acquiredOn)}
        </span>
      ),
  },
  { key: "cost", header: "Cost", align: "right", render: (_, r) => formatINR(r.cost) },
  {
    key: "status",
    header: "Status",
    render: (_, r) => (
      <div className="space-y-1">
        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
        {r.status === "draft" && r.dateToConfirm && <p className="text-xs text-amber-700">Enter the date bought</p>}
      </div>
    ),
  },
  {
    key: "id",
    header: "",
    render: (_, r) =>
      r.status === "draft" ? (
        <form action={deleteOpeningPosition}>
          <input type="hidden" name="id" value={r.id} />
          <button type="submit" className="text-xs font-medium text-red-600 hover:underline">Remove</button>
        </form>
      ) : null,
  },
];

export default async function OpeningPositionsPage() {
  const [{ user }, data] = await Promise.all([requireSession(), getOpeningData()]);
  const isAdmin = user.role === "family_admin";
  const drafts = data.rows.filter((r) => r.status === "draft");
  const approved = data.rows.filter((r) => r.status !== "draft");
  const toConfirm = drafts.filter((r) => r.dateToConfirm).length;
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const startable = data.accounts.filter((a) => a.syncedHoldings > 0 && !data.rows.some((r) => r.brokerAccountId === a.id));
  const draftAccounts = data.accounts.filter((a) => drafts.some((r) => r.brokerAccountId === a.id));

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Broker Hub"
        title="Opening Positions"
        description="The holdings each account had before the portal took over, lot by lot, with the price and date bought. Angel has no export with purchase dates, so they are entered here once, then approved. Approved lots start the FIFO ledger for tax."
        actions={
          <Button variant="outline" href={ROUTES.brokerHub}>
            Back to Broker Hub
          </Button>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <MetricCard label="Draft lots" value={formatNumber(drafts.length)} />
        <MetricCard label="Dates still to enter" value={formatNumber(toConfirm)} />
        <MetricCard label="Approved lots" value={formatNumber(approved.length)} />
      </div>

      {startable.length > 0 && (
        <Card
          title="Start from Angel holdings"
          description="Creates one draft lot per holding from the last Angel sync, at Angel's average price. Then enter the date bought for each, or split a holding into several lots."
        >
          <div className="flex flex-wrap gap-3">
            {startable.map((a) => (
              <form key={a.id} action={startFromAngelHoldings}>
                <input type="hidden" name="account" value={a.id} />
                <Button type="submit" variant="outline">
                  {a.label} · {a.syncedHoldings} holdings
                </Button>
              </form>
            ))}
          </div>
        </Card>
      )}

      <Card title="Add lots" description="Use this for holdings Angel does not show, or to split a holding bought on different dates.">
        <OpeningPositionsForm accounts={data.accounts} defaultAsOf={yesterday} />
      </Card>

      <Card
        title="Drafts"
        description={isAdmin ? "Check each lot, then approve the account. Approved lots can no longer be edited." : "A Family Admin approves these."}
        padded={false}
      >
        {isAdmin && draftAccounts.length > 0 && (
          <div className="flex flex-wrap gap-3 border-b border-line px-6 py-4">
            {draftAccounts.map((a) => (
              <form key={a.id} action={approveOpeningPositions}>
                <input type="hidden" name="account" value={a.id} />
                <Button type="submit" variant="primary">
                  Approve {a.label}
                </Button>
              </form>
            ))}
          </div>
        )}
        <DataTable columns={columns} rows={drafts} emptyMessage="No draft lots." />
      </Card>

      <Card title="Approved" padded={false}>
        <DataTable columns={columns} rows={approved} emptyMessage="Nothing approved yet." />
      </Card>
    </div>
  );
}
