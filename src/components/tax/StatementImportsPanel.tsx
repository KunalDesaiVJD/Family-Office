"use client";

import { useMemo, useState } from "react";
import { Badge, Card, DataTable, EmptyState, MetricCard, type BadgeTone, type DataTableColumn } from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { BrokerStatementFile } from "@/types/brokerStatements";

const kindLabel: Record<BrokerStatementFile["kind"], string> = {
  CONTRACT_NOTE: "Contract note",
  LEDGER: "Ledger",
  TAX_PNL: "Tax P&L",
  TRADE_SUMMARY: "Trade report",
  SMARTAPI_TRADEBOOK: "SmartAPI trade book",
};

const statusMeta: Record<BrokerStatementFile["status"], { tone: BadgeTone; label: string }> = {
  IMPORTED: { tone: "success", label: "Imported" },
  SUPERSEDED: { tone: "neutral", label: "Superseded" },
  FAILED: { tone: "danger", label: "Failed" },
  SKIPPED: { tone: "warning", label: "Skipped" },
};

const columns: DataTableColumn<BrokerStatementFile>[] = [
  { key: "account", header: "Account", render: (_v, r) => <span className="font-medium text-ink">{r.account}</span> },
  { key: "kind", header: "Statement", render: (_v, r) => <Badge tone="neutral">{kindLabel[r.kind]}</Badge> },
  { key: "fileName", header: "File", render: (_v, r) => <span className="break-all text-muted">{r.fileName}</span> },
  {
    key: "period",
    header: "Period",
    render: (_v, r) => (
      <span className="whitespace-nowrap text-muted">
        {r.periodFrom ? (r.periodFrom === r.periodTo ? formatDate(r.periodFrom) : `${formatDate(r.periodFrom)} to ${formatDate(r.periodTo)}`) : "—"}
      </span>
    ),
  },
  { key: "rowCount", header: "Rows", align: "right", render: (_v, r) => <span className="tabular-nums">{formatNumber(r.rowCount)}</span> },
  { key: "status", header: "Status", render: (_v, r) => <Badge tone={statusMeta[r.status].tone} dot>{statusMeta[r.status].label}</Badge> },
  { key: "importedAt", header: "Imported", render: (_v, r) => <span className="whitespace-nowrap text-muted">{formatDateTime(r.importedAt)}</span> },
  { key: "message", header: "Note", render: (_v, r) => <span className={r.status === "FAILED" ? "text-red-600" : "text-muted"}>{r.message || "—"}</span> },
];

/** Angel statements the office PC has imported from its report folders. */
export function StatementImportsPanel({ files }: { files: BrokerStatementFile[] }) {
  const [account, setAccount] = useState("all");
  const [kind, setKind] = useState("all");
  const accounts = useMemo(() => [...new Set(files.map((f) => f.account))].sort(), [files]);
  const shown = files.filter((f) => (account === "all" || f.account === account) && (kind === "all" || f.kind === kind));
  const count = (k: BrokerStatementFile["kind"]) => files.filter((f) => f.kind === k && f.status === "IMPORTED").length;
  const failed = files.filter((f) => f.status === "FAILED").length;
  const last = files[0]?.importedAt;

  if (files.length === 0) {
    return (
      <EmptyState
        title="No Angel statements imported yet"
        description="The office PC imports contract notes, ledgers, trade reports and tax P&L statements from the Angel Reports and Contract Notes folders every two minutes."
        icon={<Icon name="download" size={22} />}
      />
    );
  }

  const select = "rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-ink";
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <MetricCard label="Contract Notes" value={formatNumber(count("CONTRACT_NOTE"))} icon={<Icon name="documents" size={18} />} />
        <MetricCard label="Ledgers" value={formatNumber(count("LEDGER"))} icon={<Icon name="tally" size={18} />} />
        <MetricCard label="Trade Reports" value={formatNumber(count("TRADE_SUMMARY"))} icon={<Icon name="check" size={18} />} />
        <MetricCard label="Tax P&L Statements" value={formatNumber(count("TAX_PNL"))} icon={<Icon name="tax" size={18} />} />
        <MetricCard label="Failed" value={formatNumber(failed)} tone={failed ? "negative" : "default"} icon={<Icon name="alert" size={18} />} />
      </div>

      <Card
        title="Imported Statements"
        description={`Read automatically by the office PC from F:\\Family Office\\Angel Reports and Contract Notes. Last import ${last ? formatDateTime(last) : "—"}.`}
        padded={false}
        action={
          <div className="flex flex-wrap gap-2">
            <select className={select} value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Filter by account">
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select className={select} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by statement">
              <option value="all">All statements</option>
              {Object.entries(kindLabel).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        }
      >
        <DataTable columns={columns} rows={shown} emptyMessage="No statements match the filter." />
      </Card>
    </div>
  );
}
