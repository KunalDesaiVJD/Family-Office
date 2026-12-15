import type { Metadata } from "next";

import { Badge, Card, DataTable, MetricCard, PageHeader } from "@/components/ui";
import type { BadgeTone, DataTableColumn } from "@/components/ui";
import { Icon } from "@/components/icons";
import { RuleTester } from "@/components/system/RuleTester";
import { SystemNav } from "@/components/system/SystemNav";
import { SEGMENT_LABELS } from "@/config/segments";
import { listBrokerAccounts } from "@/server/data/brokers";
import {
  listApprovalPolicies,
  listPermissionGrants,
  listTenantUsers,
} from "@/server/data/controlPanel";
import { formatCompactINR } from "@/lib/format";
import type {
  ApprovalPolicy,
  ApprovalRequirement,
  PermissionGrant,
  TradingSegment,
} from "@/types/controlPanel";

export const metadata: Metadata = { title: "Control Panel" };

type Lookup = Map<string, string>;

const segmentName = (s: TradingSegment | null): string =>
  s === null ? "All segments" : SEGMENT_LABELS[s];

const limit = (v: number | null): string =>
  v === null ? "No limit" : formatCompactINR(v);

const REQUIREMENT: Record<ApprovalRequirement, { label: string; tone: BadgeTone }> = {
  auto_approve: { label: "Auto-approve", tone: "success" },
  one_checker: { label: "One checker", tone: "info" },
  two_checkers: { label: "Two checkers", tone: "warning" },
  block: { label: "Blocked", tone: "danger" },
};

function rights(g: PermissionGrant): string {
  const r = [
    g.canCreate && "Create",
    g.canModify && "Modify",
    g.canCancel && "Cancel",
    g.canApprove && "Approve",
  ].filter(Boolean);
  return r.length ? r.join(", ") : "None";
}

function grantColumns(users: Lookup, accounts: Lookup): DataTableColumn<PermissionGrant>[] {
  const userName = (id: string) => users.get(id) ?? id;
  const accountName = (id: string | null) => (id === null ? "All accounts" : accounts.get(id) ?? id);
  return [
  { key: "userId", header: "User", render: (_, g) => <span className="font-medium">{userName(g.userId)}</span> },
  { key: "brokerAccountId", header: "Account", render: (_, g) => accountName(g.brokerAccountId) },
  { key: "segment", header: "Segment", render: (_, g) => segmentName(g.segment) },
  { key: "rights", header: "Rights", render: (_, g) => rights(g) },
  { key: "maxOrderValue", header: "Per order", align: "right", render: (_, g) => limit(g.maxOrderValue) },
  { key: "maxDailyTurnover", header: "Per day", align: "right", render: (_, g) => limit(g.maxDailyTurnover) },
  {
    key: "window",
    header: "Hours (IST)",
    render: (_, g) => (g.windowStart || g.windowEnd ? `${g.windowStart ?? "Open"} to ${g.windowEnd ?? "Close"}` : "Exchange hours"),
  },
  {
    key: "active",
    header: "Status",
    render: (_, g) => <Badge tone={g.active ? "success" : "neutral"} dot>{g.active ? "Active" : "Inactive"}</Badge>,
  },
];
}

function policyColumns(accounts: Lookup): DataTableColumn<ApprovalPolicy>[] {
  const accountName = (id: string | null) => (id === null ? "All accounts" : accounts.get(id) ?? id);
  return [
  { key: "priority", header: "Order", align: "right" },
  { key: "name", header: "Rule", render: (_, p) => <span className="font-medium">{p.name}</span> },
  { key: "brokerAccountId", header: "Account", render: (_, p) => accountName(p.brokerAccountId) },
  { key: "segment", header: "Segment", render: (_, p) => segmentName(p.segment) },
  { key: "minOrderValue", header: "From value", align: "right", render: (_, p) => (p.minOrderValue === null ? "Any" : formatCompactINR(p.minOrderValue)) },
  {
    key: "requirement",
    header: "Approval",
    render: (_, p) => <Badge tone={REQUIREMENT[p.requirement].tone}>{REQUIREMENT[p.requirement].label}</Badge>,
  },
];
}

export default async function ControlPanelPage() {
  const [permissionGrants, approvalPolicies, users, brokerAccounts] = await Promise.all([
    listPermissionGrants(),
    listApprovalPolicies(),
    listTenantUsers(),
    listBrokerAccounts(),
  ]);
  const userLookup: Lookup = new Map(users.map((u) => [u.id, u.name]));
  const accountLookup: Lookup = new Map(brokerAccounts.map((a) => [a.id, `${a.ownerName} · ${a.clientCode}`]));
  const activeGrants = permissionGrants.filter((g) => g.active);
  const traders = new Set(activeGrants.filter((g) => g.canCreate).map((g) => g.userId)).size;
  const checkers = new Set(activeGrants.filter((g) => g.canApprove).map((g) => g.userId)).size;
  const policies = [...approvalPolicies].sort((a, b) => a.priority - b.priority);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
    <SystemNav />
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="System"
        title="Control Panel"
        description="Who may trade which account and segment, their limits, and which orders need a second person to approve. Every change to these rules is itself approved and audit-logged."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <MetricCard label="Users who can place orders" value={String(traders)} icon={<Icon name="broker" size={18} />} />
        <MetricCard label="Users who can approve" value={String(checkers)} icon={<Icon name="check" size={18} />} />
        <MetricCard label="Approval rules" value={String(policies.filter((p) => p.active).length)} icon={<Icon name="workflow" size={18} />} />
        <MetricCard label="Self-approval" value="Never allowed" tone="positive" icon={<Icon name="shield" size={18} />} />
      </div>

      <Card
        title="Permissions"
        description="One row per grant. A user may place an order when any active grant covers the account and segment and the order fits its limits."
        padded={false}
      >
        <DataTable
          columns={grantColumns(userLookup, accountLookup)}
          rows={permissionGrants}
          emptyMessage="No permissions granted yet. Add portal users first."
        />
      </Card>

      <Card
        title="Approval rules"
        description="Checked in order; the first rule that matches an order decides its approval. Orders that match no rule are blocked."
        padded={false}
      >
        <DataTable columns={policyColumns(accountLookup)} rows={policies} emptyMessage="No approval rules yet." />
      </Card>

      <Card title="Test a rule" description="Pick an account, segment and value to see which rule an order would hit.">
        <RuleTester policies={policies} accounts={brokerAccounts.map((a) => ({ id: a.id, label: `${a.ownerName} · ${a.clientCode}` }))} />
      </Card>
    </div>
    </div>
  );
}
