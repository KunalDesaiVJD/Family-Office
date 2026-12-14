"use client";

import { StockLink } from "@/components/stock/StockLink";
import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  MetricCard,
  type BadgeTone,
  type DataTableColumn,
} from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import {
  formatCompactINR,
  formatDate,
  formatNumber,
  formatPreciseINR,
  maskClientCode,
} from "@/lib/format";
import { TAX_PAGE_ROWS, type RealisedSummaryRow, type TaxFilterKey, type TaxFilters, type TaxView } from "@/lib/tax/taxView";
import type {
  ClosedLot,
  GainType,
  HoldingRow,
  NormalizedTrade,
  OpenLot,
  TradeImportBatch,
} from "@/lib/portfolio/types";

interface Props {
  view: TaxView;
  filters: TaxFilters;
  batches: TradeImportBatch[];
  pendingReview: number;
}

const gainTone: Record<GainType, BadgeTone> = {
  STCG: "warning",
  LTCG: "success",
  INTRADAY: "info",
  FNO: "brand",
  UNKNOWN: "neutral",
};

const ALL = "all";

const strong = (v: string) => <span className="font-medium text-ink">{v}</span>;
const muted = (v: string) => <span className="text-muted">{v}</span>;
const num = (v: number) => <span className="tabular-nums text-ink">{formatNumber(v)}</span>;
const money = (v: number) => <span className="tabular-nums text-ink">{formatPreciseINR(v)}</span>;
const signed = (v: number) => (
  <span className={`tabular-nums font-medium ${v >= 0 ? "text-emerald-600" : "text-red-600"}`}>
    {formatPreciseINR(v)}
  </span>
);
const gainBadge = (g: GainType) => <Badge tone={gainTone[g]}>{g}</Badge>;

function Select({
  label,
  value,
  onChange,
  options,
  render,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  render?: (v: string) => string;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-blue/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/20"
      >
        <option value={ALL}>All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {render ? render(o) : o}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TaxCentreClient({ view, filters, batches, pendingReview }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  // Filters live in the address bar; the office server filters and pages.
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === ALL) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  const setFilter = (k: TaxFilterKey) => (v: string) => go({ [k]: v, rows: null });
  const value = (k: TaxFilterKey) => filters[k] ?? ALL;
  const showMore = () => go({ rows: String(view.limit + TAX_PAGE_ROWS * 4) });

  const { kpi, options: opts, realisedSummary, totals } = view;
  const filteredHoldings = view.holdings;
  const filteredOpen = view.openLots;
  const filteredClosed = view.closedLots;
  const filteredTrades = view.trades;
  const hasData = view.hasData;
  const more = (shown: number, total: number) =>
    total > shown ? (
      <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
        <span>
          Showing {formatNumber(shown)} of {formatNumber(total)}
        </span>
        <Button variant="outline" size="sm" onClick={showMore} disabled={pending}>
          Show more
        </Button>
      </div>
    ) : null;

  const realisedCols: DataTableColumn<RealisedSummaryRow>[] = [
    { key: "financialYear", header: "Financial Year", render: (_v, r) => strong(r.financialYear) },
    { key: "gainType", header: "Gain Type", render: (_v, r) => gainBadge(r.gainType) },
    { key: "count", header: "Lots", align: "right", render: (_v, r) => num(r.count) },
    { key: "gain", header: "Realised Gain / Loss", align: "right", render: (_v, r) => signed(r.gain) },
  ];

  const holdingCols: DataTableColumn<HoldingRow>[] = [
    { key: "accountOwner", header: "Owner", render: (_v, r) => strong(r.accountOwner ?? "—") },
    { key: "tradingSymbol", header: "Symbol", render: (_v, r) => <StockLink symbol={r.tradingSymbol} /> },
    { key: "isin", header: "ISIN", render: (_v, r) => muted(r.isin) },
    { key: "quantity", header: "Qty", align: "right", render: (_v, r) => num(r.quantity) },
    { key: "avgCost", header: "Avg Cost", align: "right", render: (_v, r) => money(r.avgCost) },
    { key: "investedValue", header: "Invested", align: "right", render: (_v, r) => money(r.investedValue) },
    {
      key: "marketValue",
      header: "Market Value",
      align: "right",
      render: (_v, r) =>
        r.priceStatus === "priced" ? money(r.marketValue ?? 0) : <Badge tone="warning">Price pending</Badge>,
    },
    {
      key: "unrealisedGain",
      header: "Unrealised",
      align: "right",
      render: (_v, r) => (r.priceStatus === "priced" ? signed(r.unrealisedGain ?? 0) : muted("—")),
    },
  ];

  const openCols: DataTableColumn<OpenLot>[] = [
    { key: "accountOwner", header: "Owner", render: (_v, r) => strong(r.accountOwner) },
    { key: "tradingSymbol", header: "Symbol", render: (_v, r) => <StockLink symbol={r.tradingSymbol} /> },
    { key: "buyDate", header: "Buy Date", render: (_v, r) => muted(formatDate(r.buyDate)) },
    { key: "remainingQuantity", header: "Open Qty", align: "right", render: (_v, r) => num(r.remainingQuantity) },
    { key: "buyPrice", header: "Buy Price", align: "right", render: (_v, r) => money(r.buyPrice) },
    { key: "costValue", header: "Cost Value", align: "right", render: (_v, r) => money(r.costValue) },
    { key: "clientCode", header: "Client", render: (_v, r) => muted(maskClientCode(r.clientCode)) },
  ];

  const closedCols: DataTableColumn<ClosedLot>[] = [
    { key: "accountOwner", header: "Owner", render: (_v, r) => strong(r.accountOwner) },
    { key: "tradingSymbol", header: "Symbol", render: (_v, r) => <StockLink symbol={r.tradingSymbol} /> },
    { key: "quantitySold", header: "Qty", align: "right", render: (_v, r) => num(r.quantitySold) },
    { key: "buyDate", header: "Buy", render: (_v, r) => muted(formatDate(r.buyDate)) },
    { key: "sellDate", header: "Sell", render: (_v, r) => muted(formatDate(r.sellDate)) },
    { key: "holdingDays", header: "Days", align: "right", render: (_v, r) => num(r.holdingDays) },
    { key: "gainType", header: "Type", render: (_v, r) => gainBadge(r.gainType) },
    { key: "realisedGainLoss", header: "Realised", align: "right", render: (_v, r) => signed(r.realisedGainLoss) },
    { key: "financialYear", header: "FY", render: (_v, r) => muted(r.financialYear) },
  ];

  const tradeCols: DataTableColumn<NormalizedTrade>[] = [
    { key: "tradeDateTime", header: "Date", render: (_v, r) => muted(formatDate(r.tradeDateTime)) },
    { key: "accountOwner", header: "Owner", render: (_v, r) => strong(r.accountOwner) },
    { key: "tradingSymbol", header: "Symbol", render: (_v, r) => <StockLink symbol={r.tradingSymbol} /> },
    {
      key: "transactionType",
      header: "Side",
      render: (_v, r) => <Badge tone={r.transactionType === "BUY" ? "success" : "danger"}>{r.transactionType}</Badge>,
    },
    { key: "quantity", header: "Qty", align: "right", render: (_v, r) => num(r.quantity) },
    { key: "price", header: "Price", align: "right", render: (_v, r) => money(r.price) },
    { key: "totalCharges", header: "Charges", align: "right", render: (_v, r) => money(r.totalCharges) },
    { key: "source", header: "Source", render: (_v, r) => <Badge tone="neutral">{r.source}</Badge> },
  ];

  const batchCols: DataTableColumn<TradeImportBatch>[] = [
    { key: "fileName", header: "File", render: (_v, r) => strong(r.fileName ?? "—") },
    { key: "familyMemberName", header: "Member", render: (_v, r) => muted(r.familyMemberName ?? "—") },
    { key: "totalRows", header: "Rows", align: "right", render: (_v, r) => num(r.totalRows) },
    { key: "validRows", header: "Valid", align: "right", render: (_v, r) => num(r.validRows) },
    { key: "invalidRows", header: "Invalid", align: "right", render: (_v, r) => num(r.invalidRows) },
    { key: "duplicateRows", header: "Dupes", align: "right", render: (_v, r) => num(r.duplicateRows) },
    { key: "uploadedAt", header: "Uploaded", render: (_v, r) => muted(formatDate(r.uploadedAt)) },
  ];

  if (!hasData) {
    return (
      <Card title="No trades yet" description="Import historical trades or sync Angel to populate the Tax Centre.">
        <EmptyState
          title="No capital-gains data"
          description="Once trades are imported, this centre computes FIFO open/closed lots, realised and unrealised gains and STCG/LTCG classification per PAN."
          icon={<Icon name="tax" size={22} />}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button href={ROUTES.taxImports} leftIcon={<Icon name="download" size={16} />}>
                Import Historical Trades
              </Button>
              <Button variant="outline" href={ROUTES.brokerHub} leftIcon={<Icon name="sync" size={16} />}>
                Sync Angel Trades
              </Button>
              <Button variant="outline" href={ROUTES.reconciliation} leftIcon={<Icon name="alert" size={16} />}>
                Review Exceptions
              </Button>
            </div>
          }
        />
      </Card>
    );
  }

  return (
    <div className={`space-y-8 transition-opacity ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard label="Total Realised Gain" value={formatCompactINR(kpi.realised)} tone={kpi.realised >= 0 ? "positive" : "negative"} sublabel="Filtered closed lots" icon={<Icon name="funds" size={18} />} />
        <MetricCard label="STCG" value={formatCompactINR(kpi.stcg)} sublabel="Short-term" icon={<Icon name="broker" size={18} />} />
        <MetricCard label="LTCG" value={formatCompactINR(kpi.ltcg)} tone="positive" sublabel="Long-term" icon={<Icon name="funds" size={18} />} />
        <MetricCard label="Unrealised Gain" value={formatCompactINR(kpi.unrealised)} tone={kpi.unrealised >= 0 ? "positive" : "negative"} sublabel="Priced holdings" icon={<Icon name="sparkle" size={18} />} />
        <MetricCard label="Open Lots" value={formatNumber(kpi.openLots)} sublabel="Currently held" icon={<Icon name="documents" size={18} />} />
        <MetricCard label="Sold Lots" value={formatNumber(kpi.closedLots)} sublabel="Closed positions" icon={<Icon name="check" size={18} />} />
        <MetricCard label="Total Charges" value={formatCompactINR(kpi.charges)} tone="warning" sublabel="Allocated to lots" icon={<Icon name="tax" size={18} />} />
        <MetricCard label="Trades Pending Review" value={formatNumber(pendingReview)} tone={pendingReview > 0 ? "warning" : "default"} sublabel="Awaiting import review" icon={<Icon name="alert" size={18} />} />
      </div>

      {/* Filters */}
      <Card title="Filters" description="Narrow the schedules by year, entity, account or instrument.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Select label="Financial Year" value={value("fy")} onChange={setFilter("fy")} options={opts.fy} />
          <Select label="Family Member" value={value("owner")} onChange={setFilter("owner")} options={opts.owner} />
          <Select label="PAN" value={value("pan")} onChange={setFilter("pan")} options={opts.pan} />
          <Select label="Broker Account" value={value("broker")} onChange={setFilter("broker")} options={opts.broker} />
          <Select label="Client Code" value={value("client")} onChange={setFilter("client")} options={opts.client} render={maskClientCode} />
          <Select label="Symbol" value={value("symbol")} onChange={setFilter("symbol")} options={opts.symbol} />
          <Select label="ISIN" value={value("isin")} onChange={setFilter("isin")} options={opts.isin} />
          <Select label="Gain Type" value={value("gainType")} onChange={setFilter("gainType")} options={opts.gainType} />
          <Select label="Source" value={value("source")} onChange={setFilter("source")} options={opts.source} />
        </div>
      </Card>

      {/* Professional warnings */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="flex items-start gap-3 rounded-xl2 border border-amber-200 bg-amber-50/70 px-4 py-3">
          <span className="mt-0.5 shrink-0 text-amber-600"><Icon name="alert" size={18} /></span>
          <p className="text-sm text-ink">Tax calculations are prepared for internal review and CA verification.</p>
        </div>
        <div className="flex items-start gap-3 rounded-xl2 border border-blue-200 bg-blue-50/70 px-4 py-3">
          <span className="mt-0.5 shrink-0 text-brand-blue"><Icon name="shield" size={18} /></span>
          <p className="text-sm text-ink">Contract note and broker ledger reconciliation should be completed before filing.</p>
        </div>
      </div>

      {/* Export placeholders */}
      <Card title="Reports & Exports" description="Report generation arrives with the reporting service. Buttons are placeholders.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled leftIcon={<Icon name="download" size={16} />}>CA Excel Export</Button>
          <Button variant="outline" disabled leftIcon={<Icon name="download" size={16} />}>Capital Gain Report PDF</Button>
          <Button variant="outline" disabled leftIcon={<Icon name="download" size={16} />}>Broker-wise Trade Report</Button>
          <Button variant="outline" disabled leftIcon={<Icon name="download" size={16} />}>PAN-wise Report</Button>
        </div>
      </Card>

      {/* Tables */}
      <Card title="Realised Gains" description="Realised gain / loss grouped by financial year and gain type." padded={false}>
        <DataTable columns={realisedCols} rows={realisedSummary} emptyMessage="No realised gains for the current filters." />
      </Card>

      <Card title="Unrealised Holdings" description="Open positions valued at latest price (where available)." padded={false}>
        <DataTable columns={holdingCols} rows={filteredHoldings} emptyMessage="No holdings for the current filters." />
        {more(filteredHoldings.length, totals.holdings)}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Open Lots" description="FIFO buy lots still held." padded={false}>
          <DataTable columns={openCols} rows={filteredOpen} rowKey="buyTradeId" emptyMessage="No open lots." />
          {more(filteredOpen.length, totals.openLots)}
        </Card>
        <Card title="Closed Lots" description="Matched buy → sell lots with realised gain." padded={false}>
          <DataTable columns={closedCols} rows={filteredClosed} emptyMessage="No closed lots." />
          {more(filteredClosed.length, totals.closedLots)}
        </Card>
      </div>

      <Card title="Trade History" description="Normalised trade book across all imported sources." padded={false}>
        <DataTable columns={tradeCols} rows={filteredTrades} emptyMessage="No trades for the current filters." />
        {more(filteredTrades.length, totals.trades)}
      </Card>

      <Card title="Import Batches" description="Historical trade imports feeding the ledger." padded={false}>
        <DataTable columns={batchCols} rows={batches} emptyMessage="No import batches." />
      </Card>
    </div>
  );
}
