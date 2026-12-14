import type { Metadata } from "next";

import {
  Badge,
  Button,
  Card,
  DataTable,
  MetricCard,
  PageHeader,
  type BadgeTone,
  type DataTableColumn,
} from "@/components/ui";
import { Icon } from "@/components/icons";
import { listApprovalRequests, listAuditLog, type ApprovalRequest } from "@/server/data/workflow";
import type { AuditLogEntry } from "@/types/tenant";
import {
  formatCompactINR,
  formatDateTime,
  formatDate,
  formatNumber,
} from "@/lib/format";

export const metadata: Metadata = { title: "Workflow Centre" };

const stageTone: Record<ApprovalRequest["stage"], BadgeTone> = {
  pending: "warning",
  awaiting_checker: "info",
  approved: "success",
  rejected: "danger",
};

const stageLabel: Record<ApprovalRequest["stage"], string> = {
  pending: "Pending",
  awaiting_checker: "Awaiting Checker",
  approved: "Approved",
  rejected: "Rejected",
};

const approvalColumns: DataTableColumn<ApprovalRequest>[] = [
  {
    key: "request",
    header: "Request",
    render: (_v, row) => (
      <span className="font-medium text-ink">{row.request}</span>
    ),
  },
  {
    key: "entity",
    header: "Entity",
    render: (_v, row) => <span className="text-muted">{row.entity}</span>,
  },
  {
    key: "requestedBy",
    header: "Requested By",
    render: (_v, row) => <span className="text-muted">{row.requestedBy}</span>,
  },
  {
    key: "amount",
    header: "Amount",
    align: "right",
    render: (_v, row) => (
      <span className="tabular-nums text-ink">
        {row.amount === 0 ? "—" : formatCompactINR(row.amount)}
      </span>
    ),
  },
  {
    key: "stage",
    header: "Stage",
    render: (_v, row) => (
      <Badge tone={stageTone[row.stage]} dot>
        {stageLabel[row.stage]}
      </Badge>
    ),
  },
  {
    key: "raisedAt",
    header: "Raised",
    render: (_v, row) => (
      <span className="text-muted">{formatDate(row.raisedAt)}</span>
    ),
  },
];

const auditColumns: DataTableColumn<AuditLogEntry>[] = [
  {
    key: "actor",
    header: "Actor",
    render: (_v, row) => (
      <span className="font-medium text-ink">{row.actor}</span>
    ),
  },
  {
    key: "action",
    header: "Action",
    render: (_v, row) => (
      <span className="text-ink">{row.action}</span>
    ),
  },
  {
    key: "entity",
    header: "Entity",
    render: (_v, row) => <span className="text-muted">{row.entity}</span>,
  },
  {
    key: "detail",
    header: "Detail",
    render: (_v, row) => <span className="text-muted">{row.detail}</span>,
  },
  {
    key: "timestamp",
    header: "Timestamp",
    align: "right",
    render: (_v, row) => (
      <span className="tabular-nums text-muted">
        {formatDateTime(row.timestamp)}
      </span>
    ),
  },
];

export default async function WorkflowCentrePage() {
  const [approvalRequests, auditLog] = await Promise.all([listApprovalRequests(), listAuditLog()]);
  const pendingApprovals = approvalRequests.filter(
    (request) =>
      request.stage === "pending" || request.stage === "awaiting_checker"
  ).length;
  const auditEvents = auditLog.length;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Intelligence"
        title="Workflow Centre"
        description="Route maker-checker approvals and maintain a tamper-evident audit trail across the tenant."
        actions={
          <Button
            variant="outline"
            size="md"
            leftIcon={<Icon name="download" size={16} />}
          >
            Export
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <MetricCard
          label="Pending Approvals"
          value={formatNumber(pendingApprovals)}
          sublabel="In the queue"
          tone="warning"
          icon={<Icon name="workflow" size={18} />}
        />
        <MetricCard
          label="Awaiting Me"
          value="2"
          sublabel="Assigned as checker"
          icon={<Icon name="check" size={18} />}
        />
        <MetricCard
          label="Approved"
          value="18"
          sublabel="30 days"
          tone="positive"
          icon={<Icon name="shield" size={18} />}
        />
        <MetricCard
          label="Audit Events"
          value={formatNumber(auditEvents)}
          sublabel="342 lifetime"
          icon={<Icon name="documents" size={18} />}
        />
        <MetricCard
          label="SLA Breaches"
          value="1"
          sublabel="Past due for review"
          tone="negative"
          icon={<Icon name="alert" size={18} />}
        />
      </div>

      <Card
        title="Approval Queue"
        description="Maker-checker requests awaiting review, sign-off or disbursement across the family's entities."
        padded={false}
      >
        <DataTable
          columns={approvalColumns}
          rows={approvalRequests}
          emptyMessage="No approvals in the queue."
        />
      </Card>

      <Card
        title="Audit Log"
        description="Chronological, tamper-evident record of privileged actions taken within the tenant."
        padded={false}
      >
        <DataTable
          columns={auditColumns}
          rows={auditLog}
          emptyMessage="No audit events recorded."
        />
      </Card>

      <Card className="border-dashed">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 text-muted">
              <Icon name="workflow" size={18} />
            </span>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-ink">
                  Configurable approval engine
                </h3>
                <Badge tone="neutral" dot>
                  Planned
                </Badge>
              </div>
              <p className="max-w-2xl text-sm text-muted">
                Rule-based routing, threshold-driven maker-checker chains and
                immutable audit exports are on the roadmap. Approval policies
                will be configurable per entity and per role once the workflow
                engine goes live.
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm">
            Request early access
          </Button>
        </div>
      </Card>
    </div>
  );
}
