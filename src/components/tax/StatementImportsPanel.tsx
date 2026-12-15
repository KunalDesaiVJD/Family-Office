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

const PAGE = 50;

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
  const [limit, setLimit] = useState(PAGE);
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

  const select = "rounded-lg border border-line bg-card px-3 py-1.5 text-sm text-ink";

  // Status board: per account, how far each statement type is covered, and what failed.
  const board = accounts.map((name) => {
    const mine = files.filter((f) => f.account === name);
    const latest = (k: BrokerStatementFile["kind"]) =>
      mine.filter((f) => f.kind === k && f.status === "IMPORTED").map((f) => f.periodTo || f.periodFrom).filter(Boolean).sort().at(-1) ?? "";
    return {
      name,
      code: mine[0]?.clientCode ?? "",
      ledger: latest("LEDGER"),
      notes: latest("CONTRACT_NOTE"),
      pnl: latest("TAX_PNL"),
      last: mine.map((f) => f.importedAt).sort().at(-1) ?? "",
      failed: mine.filter((f) => f.status === "FAILED"),
    };
  });
  const upTo = (d: string) => (d ? formatDate(d) : <span className="text-amber-600 dark:text-amber-300">None yet</span>);

  return (
    <div className="space-y-6">
      <Card title="Status by account" description="How far each account's statements reach, and anything that failed. The office PC checks the folders every two minutes." padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line text-xs text-muted">
              <tr>
                <th className="px-5 py-2.5 text-left font-medium sm:px-6">Account</th>
                <th className="px-4 py-2.5 text-left font-medium">Ledger up to</th>
                <th className="px-4 py-2.5 text-left font-medium">Contract notes up to</th>
                <th className="px-4 py-2.5 text-left font-medium">Tax P&amp;L up to</th>
                <th className="px-4 py-2.5 text-left font-medium">Last import</th>
                <th className="px-5 py-2.5 text-left font-medium sm:px-6">Problems</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {board.map((b) => (
                <tr key={b.name}>
                  <td className="px-5 py-3 font-medium text-ink sm:px-6">
                    <button type="button" onClick={() => setAccount(b.name)} className="text-left hover:text-brand-blue">
                      {b.name} <span className="text-xs text-muted">{b.code}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink">{upTo(b.ledger)}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink">{upTo(b.notes)}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink">{upTo(b.pnl)}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted">{b.last ? formatDateTime(b.last) : "—"}</td>
                  <td className="px-5 py-3 sm:px-6">
                    {b.failed.length ? (
                      <span className="text-down" title={b.failed.map((f) => `${f.fileName}: ${f.message}`).join("\n")}>
                        {b.failed.length} failed · {b.failed[0].message || b.failed[0].fileName}
                      </span>
                    ) : (
                      <span className="text-up">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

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
        <DataTable columns={columns} rows={shown.slice(0, limit)} emptyMessage="No statements match the filter." />
        {shown.length > limit && (
          <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
            <span>Showing {formatNumber(limit)} of {formatNumber(shown.length)}</span>
            <button type="button" onClick={() => setLimit(limit + PAGE)} className="rounded-full bg-raised px-3 py-1.5 text-[13px] font-medium text-ink">Show 50 more</button>
          </div>
        )}
      </Card>
    </div>
  );
}
