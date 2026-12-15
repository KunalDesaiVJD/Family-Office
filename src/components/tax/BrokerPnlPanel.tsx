"use client";

import { useMemo, useState } from "react";
import { Badge, Card, DataTable, MetricCard, type DataTableColumn } from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatCompactINR, formatDate, formatINR, formatNumber } from "@/lib/format";
import type { BrokerDividendRow, BrokerPnlStatementRow, BrokerRealisedRow } from "@/types/brokerStatements";

interface Props {
  statements: BrokerPnlStatementRow[];
  realised: BrokerRealisedRow[];
  dividends: BrokerDividendRow[];
}

const money = (v: number) => (
  <span className={`tabular-nums ${v < 0 ? "text-red-600" : "text-ink"}`}>{v ? formatINR(v) : "—"}</span>
);
const dateCell = (v: string) => <span className="whitespace-nowrap text-muted">{v ? formatDate(v) : "—"}</span>;

const categoryLabel: Record<string, string> = {
  DELIVERY: "Delivery",
  INTRADAY: "Intraday",
  BUYBACK: "Buyback",
  FUTURES: "Futures",
  OPTIONS: "Options",
  OTHER: "Other",
};

const statementCols: DataTableColumn<BrokerPnlStatementRow>[] = [
  { key: "account", header: "Account", render: (_v, r) => <span className="font-medium text-ink">{r.account}</span> },
  { key: "financialYear", header: "FY", render: (_v, r) => <span className="text-muted">{r.financialYear}</span> },
  { key: "periodTo", header: "Up to", render: (_v, r) => dateCell(r.periodTo) },
  { key: "stcg", header: "STCG", align: "right", render: (_v, r) => money(r.stcg) },
  { key: "ltcg", header: "LTCG", align: "right", render: (_v, r) => money(r.ltcg) },
  { key: "intraday", header: "Intraday", align: "right", render: (_v, r) => money(r.intraday) },
  { key: "fno", header: "F&O", align: "right", render: (_v, r) => money(r.futures + r.options) },
  { key: "charges", header: "Charges", align: "right", render: (_v, r) => money(r.charges) },
  { key: "dividends", header: "Dividends", align: "right", render: (_v, r) => money(r.dividends) },
  { key: "taxable", header: "Taxable P&L", align: "right", render: (_v, r) => <span className="font-semibold">{money(r.taxable)}</span> },
  { key: "stUnrealised", header: "Unrealised ST", align: "right", render: (_v, r) => money(r.stUnrealised) },
  { key: "ltUnrealised", header: "Unrealised LT", align: "right", render: (_v, r) => money(r.ltUnrealised) },
];

const realisedCols: DataTableColumn<BrokerRealisedRow>[] = [
  { key: "account", header: "Account", render: (_v, r) => <span className="font-medium text-ink">{r.account}</span> },
  { key: "symbol", header: "Scrip", render: (_v, r) => <span className="font-medium text-ink">{r.symbol}</span> },
  { key: "category", header: "Type", render: (_v, r) => <Badge tone="neutral">{categoryLabel[r.category] ?? r.category}</Badge> },
  { key: "quantity", header: "Qty", align: "right", render: (_v, r) => <span className="tabular-nums">{formatNumber(r.quantity)}</span> },
  { key: "buyDate", header: "Bought", render: (_v, r) => dateCell(r.buyDate) },
  { key: "sellDate", header: "Sold", render: (_v, r) => dateCell(r.sellDate) },
  { key: "buyValue", header: "Buy Value", align: "right", render: (_v, r) => money(r.buyValue) },
  { key: "sellValue", header: "Sell Value", align: "right", render: (_v, r) => money(r.sellValue) },
  { key: "charges", header: "Charges", align: "right", render: (_v, r) => money(r.charges) },
  { key: "shortTerm", header: "Short Term", align: "right", render: (_v, r) => money(r.shortTerm) },
  { key: "longTerm", header: "Long Term", align: "right", render: (_v, r) => money(r.longTerm) },
  { key: "netPnl", header: "Net P&L", align: "right", render: (_v, r) => <span className="font-semibold">{money(r.netPnl)}</span> },
];

const dividendCols: DataTableColumn<BrokerDividendRow>[] = [
  { key: "account", header: "Account", render: (_v, r) => <span className="font-medium text-ink">{r.account}</span> },
  { key: "symbol", header: "Scrip", render: (_v, r) => <span className="font-medium text-ink">{r.symbol}</span> },
  { key: "date", header: "Date", render: (_v, r) => dateCell(r.date) },
  { key: "quantity", header: "Qty", align: "right", render: (_v, r) => <span className="tabular-nums">{formatNumber(r.quantity)}</span> },
  { key: "rate", header: "Rate", align: "right", render: (_v, r) => money(r.rate) },
  { key: "amount", header: "Amount", align: "right", render: (_v, r) => money(r.amount) },
];

/** Angel's own tax P&L statements, for tying our FIFO books to Angel's at year end. */
export function BrokerPnlPanel({ statements, realised, dividends }: Props) {
  const years = useMemo(() => [...new Set(statements.map((s) => s.financialYear))].sort().reverse(), [statements]);
  const accounts = useMemo(() => [...new Set(statements.map((s) => s.account))].sort(), [statements]);
  const [year, setYear] = useState(years[0] ?? "");
  const [account, setAccount] = useState("all");
  const match = (r: { financialYear: string; account: string }) => r.financialYear === year && (account === "all" || r.account === account);
  const rows = statements.filter(match);
  const total = (k: keyof BrokerPnlStatementRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const select = "rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-ink";

  if (statements.length === 0) return null;
  const filters = (
    <div className="flex flex-wrap gap-2">
      <select className={select} value={year} onChange={(e) => setYear(e.target.value)} aria-label="Financial year">
        {years.map((y) => (
          <option key={y} value={y}>
            FY {y}
          </option>
        ))}
      </select>
      <select className={select} value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Account">
        <option value="all">All accounts</option>
        {accounts.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Angel Tax P&amp;L Statements</h2>
          <p className="text-sm text-muted">Angel&apos;s own FIFO figures from its tax P&amp;L reports, imported automatically. Use them to tie our books to Angel&apos;s at year end.</p>
        </div>
        {filters}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <MetricCard label="Short Term (STCG)" value={formatCompactINR(total("stcg"))} tone={total("stcg") < 0 ? "negative" : "positive"} icon={<Icon name="tax" size={18} />} />
        <MetricCard label="Long Term (LTCG)" value={formatCompactINR(total("ltcg"))} tone={total("ltcg") < 0 ? "negative" : "positive"} icon={<Icon name="tax" size={18} />} />
        <MetricCard label="Intraday" value={formatCompactINR(total("intraday"))} sublabel="Speculative" />
        <MetricCard label="F&O" value={formatCompactINR(total("futures") + total("options"))} sublabel="Business income" />
        <MetricCard label="Dividends" value={formatCompactINR(total("dividends"))} icon={<Icon name="cash" size={18} />} />
        <MetricCard
          label="Unrealised (open holdings)"
          value={formatCompactINR(total("stUnrealised") + total("ltUnrealised"))}
          tone={total("stUnrealised") + total("ltUnrealised") < 0 ? "negative" : "positive"}
          sublabel={`ST ${formatCompactINR(total("stUnrealised"))} · LT ${formatCompactINR(total("ltUnrealised"))} · as on statement date`}
        />
      </div>

      <Card title="By Account" description="Totals as printed on each account's latest Angel tax P&L statement." padded={false}>
        <DataTable columns={statementCols} rows={rows} emptyMessage="No statement for this year." />
      </Card>

      <Card title="Realised Trades" description="Each closed lot as Angel matched it (FIFO)." padded={false}>
        <DataTable columns={realisedCols} rows={realised.filter(match)} emptyMessage="No realised trades for this selection." />
      </Card>

      <Card title="Dividends" description="Dividends Angel recorded for these accounts." padded={false}>
        <DataTable columns={dividendCols} rows={dividends.filter(match)} emptyMessage="No dividends for this selection." />
      </Card>
    </section>
  );
}
