import type { Metadata } from "next";

import {
  Badge,
  Button,
  Card,
  DataTable,
  MetricCard,
  PageHeader,
} from "@/components/ui";
import type { BadgeTone, DataTableColumn } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ServiceHealthCard } from "@/components/system/ServiceHealthCard";
import { SystemNav } from "@/components/system/SystemNav";
import { getTenantProfile, listPortalUsers } from "@/server/data/admin";
import { getServiceHealth } from "@/server/data/serviceHealth";
import type { FeatureFlag, Tenant, TenantUser } from "@/types/tenant";

type PortalUser = Awaited<ReturnType<typeof listPortalUsers>>[number];
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Admin Settings" };

const buildFeatureFlags = (flags: Tenant["featureFlags"]): FeatureFlag[] => [
  {
    key: "brokerHub",
    label: "Broker Hub",
    description:
      "Consolidated demat holdings and broker cash across trading accounts.",
    enabled: flags.brokerHub ?? true,
    scope: "tenant",
  },
  {
    key: "tallySync",
    label: "Tally Sync",
    description:
      "Ledger reconciliation between books of account and holdings.",
    enabled: flags.tallySync ?? true,
    scope: "tenant",
  },
  {
    key: "taxCentre",
    label: "Tax Centre",
    description:
      "FIFO capital-gains computation, STCG/LTCG schedules and trade import.",
    enabled: flags.taxCentre ?? true,
    scope: "tenant",
  },
  {
    key: "reconciliation",
    label: "Reconciliation Centre",
    description:
      "Broker holdings, funds and trade book reconciled against the internal ledger.",
    enabled: flags.reconciliation ?? true,
    scope: "tenant",
  },
  {
    key: "controlledTrading",
    label: "Controlled Trading",
    description:
      "Maker-checker order placement with tenant-level approval limits.",
    enabled: flags.controlledTrading ?? false,
    scope: "tenant",
  },
  {
    key: "billing",
    label: "Billing & Invoicing",
    description:
      "Subscription plans, usage metering and invoice generation.",
    enabled: flags.billing ?? false,
    scope: "global",
  },
  {
    key: "ssoEnforcement",
    label: "SSO Enforcement",
    description:
      "Mandatory single sign-on for every member of the tenant.",
    enabled: false,
    scope: "global",
  },
];

const titleCase = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);


const statusToneMap: Record<TenantUser["status"], BadgeTone> = {
  active: "success",
  invited: "info",
  suspended: "danger",
};

const userColumns: DataTableColumn<PortalUser>[] = [
  {
    key: "name",
    header: "User",
    render: (_v, row) => (
      <span className="font-medium text-ink">{row.name}</span>
    ),
  },
  {
    key: "email",
    header: "Email",
    render: (_v, row) => <span className="text-muted">{row.email}</span>,
  },
  {
    key: "role",
    header: "Role",
    render: (_v, row) => (
      <Badge tone="brand">{titleCase(row.role)}</Badge>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (_v, row) => (
      <Badge tone={statusToneMap[row.status]} dot>
        {titleCase(row.status)}
      </Badge>
    ),
  },
  {
    key: "lastActiveAt",
    header: "Last Active",
    align: "right",
    render: (_v, row) => (
      <span className="tabular-nums text-muted">
        {formatDateTime(row.lastActiveAt)}
      </span>
    ),
  },
];


export default async function AdminSettingsPage() {
  const [tenant, users, health] = await Promise.all([
    getTenantProfile(),
    listPortalUsers(),
    getServiceHealth().catch(() => ({ components: [], events: [] })),
  ]);
  const renderedAt = Date.now();
  const featureFlags = buildFeatureFlags(tenant?.featureFlags ?? {});
  const activeUsers = users.filter((user) => user.status === "active").length;
  const distinctRoles = new Set(users.map((user) => user.role)).size;
  const flagsOn = featureFlags.filter((flag) => flag.enabled).length;
  const profileFields: { label: string; value: string }[] = [
    { label: "Tenant Name", value: tenant?.name ?? "Not set up" },
    { label: "Slug", value: tenant?.slug ?? "" },
    { label: "Plan", value: tenant ? titleCase(tenant.plan) : "" },
    { label: "Base Currency", value: tenant?.baseCurrency ?? "INR" },
    { label: "Primary Contact", value: tenant?.primaryContact || "Not set" },
    { label: "Onboarded", value: tenant ? formatDate(tenant.onboardedAt) : "" },
  ];
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
    <SystemNav />
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="System"
        title="Admin Settings"
        description="Tenant profile, portal health, users and roles, and feature flags for the family office control plane."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Plan"
          value={tenant ? titleCase(tenant.plan) : "Not set up"}
          sublabel="Subscription tier"
          icon={<Icon name="admin" size={18} />}
        />
        <MetricCard
          label="Active Users"
          value={String(activeUsers)}
          sublabel={`${users.length} total seats`}
          tone="positive"
          icon={<Icon name="family" size={18} />}
        />
        <MetricCard
          label="Roles"
          value={String(distinctRoles)}
          sublabel="Distinct access roles"
          icon={<Icon name="shield" size={18} />}
        />
        <MetricCard
          label="Feature Flags On"
          value={String(flagsOn)}
          sublabel={`of ${featureFlags.length} configured`}
          icon={<Icon name="sparkle" size={18} />}
        />
      </div>

      <ServiceHealthCard components={health.components} events={health.events} now={renderedAt} />

      <Card
        title="Tenant Profile"
        description="Core identity and billing configuration for this tenant."
      >
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {profileFields.map((field) => (
            <div key={field.label} className="space-y-1">
              <p className="text-[12px] text-muted">
                {field.label}
              </p>
              <p className="font-medium text-ink">{field.value}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="Users & Roles"
        description="Directory of members, advisors and auditors with access to the tenant."
        padded={false}
      >
        <DataTable columns={userColumns} rows={users} emptyMessage="No portal users yet." />
      </Card>

      <Card
        title="Feature Flags"
        description="Module and platform toggles governing what this tenant can access."
      >
        <div className="space-y-3">
          {featureFlags.map((flag) => (
            <div
              key={flag.key}
              className="flex items-start justify-between gap-4 rounded-xl border border-line p-4"
            >
              <div className="space-y-1">
                <p className="font-medium text-ink">{flag.label}</p>
                <p className="text-sm text-muted">{flag.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={flag.enabled ? "success" : "neutral"} dot>
                  {flag.enabled ? "On" : "Off"}
                </Badge>
                <Badge tone="info">{titleCase(flag.scope)}</Badge>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
    </div>
  );
}
