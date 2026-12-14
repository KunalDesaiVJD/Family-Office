import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, PageHeader, type DataTableColumn } from "@/components/ui";
import { KillSwitchForm } from "@/components/tools/KillSwitchForm";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { formatDateTime } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { listHalts, listToolAccounts, type HaltRow } from "@/server/data/tradingTools";
import { liftKillSwitch } from "./actions";

export const metadata: Metadata = { title: "Kill Switch" };

export default async function KillSwitchPage() {
  const [{ user }, accounts, halts] = await Promise.all([requireSession(), listToolAccounts(), listHalts()]);
  const isAdmin = user.role === "family_admin";
  const active = halts.filter((h) => !h.liftedAt);

  const columns: DataTableColumn<HaltRow>[] = [
    { key: "createdAt", header: "Stopped", render: (v) => formatDateTime(String(v)) },
    { key: "scope", header: "Scope" },
    { key: "reason", header: "Reason" },
    { key: "haltedBy", header: "By" },
    {
      key: "liftedAt",
      header: "Status",
      render: (_v, h) =>
        h.liftedAt ? (
          <span className="text-xs text-muted">Back on {formatDateTime(h.liftedAt)}{h.liftedBy ? ` by ${h.liftedBy}` : ""}</span>
        ) : (
          <Badge tone="danger" dot>Trading stopped</Badge>
        ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (_v, h) =>
        !h.liftedAt && isAdmin ? (
          <form action={liftKillSwitch}>
            <input type="hidden" name="haltId" value={h.id} />
            <Button size="sm" variant="outline" type="submit">Switch trading back on</Button>
          </form>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title="Kill Switch"
        description="Stop all new trading at once, for one account or the whole family. The office PC refuses every new order and GTT while it is on."
      />
      <TradingToolsNav active={ROUTES.killSwitch} />
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          {active.length === 0 ? (
            <Badge tone="success" dot>Trading is on for every account</Badge>
          ) : (
            active.map((h) => <Badge key={h.id} tone="danger" dot>Stopped: {h.scope}</Badge>)
          )}
        </div>
      </Card>
      <Card title="Stop trading" description={isAdmin ? "Only you, as Family Admin, can switch it back on." : "Only the Family Admin can switch it back on."}>
        <KillSwitchForm accounts={accounts} />
      </Card>
      <Card padded={false} title="History">
        <DataTable columns={columns} rows={halts} emptyMessage="The kill switch has never been used." />
      </Card>
    </div>
  );
}
