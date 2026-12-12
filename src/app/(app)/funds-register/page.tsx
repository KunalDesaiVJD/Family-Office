import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, PageHeader } from "@/components/ui";
import type { BadgeTone, DataTableColumn } from "@/components/ui";
import { brokerAccounts } from "@/data/mockBrokerAccounts";
import { fundTransfers, fundsPosition } from "@/data/mockFunds";
import { checkFunds } from "@/lib/funds/fundsCheck";
import { formatDate, formatINR } from "@/lib/format";
import type { FundTransfer, FundTransferStatus, FundsCheckMessage } from "@/types/funds";

export const metadata: Metadata = { title: "Funds Register" };

const accountName = (id: string): string => {
  const a = brokerAccounts.find((b) => b.id === id);
  return a ? `${a.ownerName} · ${a.clientCode}` : id;
};

const STATUS: Record<FundTransferStatus, { label: string; tone: BadgeTone }> = {
  reported: { label: "Reported", tone: "warning" },
  confirmed: { label: "Matched with Angel", tone: "success" },
  mismatch: { label: "Mismatch", tone: "danger" },
};

const SEVERITY_TONE: Record<FundsCheckMessage["severity"], BadgeTone> = {
  error: "danger",
  warning: "warning",
  info: "success",
};

type PositionRow = (typeof fundsPosition)[number] & { id: string; message: FundsCheckMessage };

const positionRows: PositionRow[] = fundsPosition.map((p) => ({
  ...p,
  id: p.brokerAccountId,
  // required = 0: this is the standing comparison, not a specific order.
  message: checkFunds({ required: 0, recordedAvailable: p.recordedAvailable, brokerAvailable: p.brokerAvailable })
    .messages[0],
}));

const positionColumns: DataTableColumn<PositionRow>[] = [
  { key: "brokerAccountId", header: "Account", render: (_, r) => <span className="font-medium">{accountName(r.brokerAccountId)}</span> },
  { key: "recordedAvailable", header: "Per our books", align: "right", render: (_, r) => formatINR(r.recordedAvailable) },
  {
    key: "brokerAvailable",
    header: "Per Angel (live)",
    align: "right",
    render: (_, r) => (r.brokerAvailable === null ? "Not available" : formatINR(r.brokerAvailable)),
  },
  {
    key: "message",
    header: "Check",
    render: (_, r) => (
      <div className="space-y-1">
        <Badge tone={SEVERITY_TONE[r.message.severity]} dot>
          {r.message.severity === "info" ? "In step" : r.message.severity === "warning" ? "Action needed" : "Blocked"}
        </Badge>
        <p className="max-w-md text-xs text-muted">{r.message.text}</p>
      </div>
    ),
  },
];

const transferColumns: DataTableColumn<FundTransfer>[] = [
  { key: "transferDate", header: "Date", render: (_, t) => formatDate(t.transferDate) },
  { key: "brokerAccountId", header: "Account", render: (_, t) => accountName(t.brokerAccountId) },
  {
    key: "direction",
    header: "Type",
    render: (_, t) => <Badge tone={t.direction === "pay_in" ? "info" : "neutral"}>{t.direction === "pay_in" ? "Added to Angel" : "Withdrawn from Angel"}</Badge>,
  },
  { key: "amount", header: "Amount", align: "right", render: (_, t) => formatINR(t.amount) },
  { key: "mode", header: "Mode" },
  { key: "reference", header: "Reference", render: (_, t) => t.reference ?? "—" },
  { key: "reportedBy", header: "Reported by" },
  { key: "status", header: "Status", render: (_, t) => <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge> },
];

export default function FundsRegisterPage() {
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Wealth"
        title="Funds Register"
        description="Report every deposit into, or withdrawal from, an Angel account with its date. Before each order the portal checks Angel's live funds; when Angel and this register disagree, you are asked to report the missing entry. Figures shown are illustrative mock data."
        actions={<Button variant="primary">Report a deposit or withdrawal</Button>}
      />

      <Card
        title="Funds check by account"
        description="Our books against Angel's live available funds. Orders are blocked only when Angel itself lacks the funds."
        padded={false}
      >
        <DataTable columns={positionColumns} rows={positionRows} />
      </Card>

      <Card title="Reported deposits and withdrawals" padded={false}>
        <DataTable columns={transferColumns} rows={fundTransfers} />
      </Card>
    </div>
  );
}
