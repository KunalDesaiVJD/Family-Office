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
import { TAX_PAGE_ROWS, type MemberTaxRow, type RealisedSummaryRow, type TaxFilterKey, type TaxFilters, type TaxView } from "@/lib/tax/taxView";
import type {
  ClosedLot,
  GainType,
  HoldingRow,
  NormalizedTrade,
  OpenLot,
  TradeImportBatch,
} from "@/lib/portfolio/types";

export type TaxTab = "summary" | "realised" | "unrealised" | "lots" | "trades" | "reports";

const TABS: { key: TaxTab; label: string }[] = [
  { key: "summary", label: "Summary" },
  { key: "realised", label: "Realised" },
  { key: "unrealised", label: "Unrealised" },
  { key: "lots", label: "Open lots" },
  { key: "trades", label: "Trades" },
  { key: "reports", label: "Reports" },
];

interface Props {
  tab: TaxTab;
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
  <span className={`tabular-nums font-medium ${v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted"}`}>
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

export function TaxCentreClient({ tab, view, filters, batches, pendingReview }: Props) {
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
  // "all" is kept in the address bar for the year, so it does not snap back to the latest FY.
  const setFilter = (k: TaxFilterKey) => (v: string) =>
    k === "fy" ? startTransition(() => {
      const next = new URLSearchParams(params.toString());
      next.set("fy", v);
      next.delete("rows");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }) : go({ [k]: v, rows: null });
  const exportHref = (sheet?: string) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
    if (!filters.fy) q.set("fy", "all");
    if (sheet) q.set("sheet", sheet);
    return `${ROUTES.taxCentre}/export?${q.toString()}`;
  };
  const value = (k: TaxFilterKey) => filters[k] ?? ALL;
  const showMore = () => go({ rows: String(view.limit + TAX_PAGE_ROWS) });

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
          Show {formatNumber(Math.min(TAX_PAGE_ROWS, total - shown))} more
        </Button>
      </div>
    ) : null;

  const realisedCols: DataTableColumn<RealisedSummaryRow>[] = [
    { key: "financialYear", header: "Financial Year", render: (_v, r) => strong(r.financialYear) },
    { key: "gainType", header: "Gain Type", render: (_v, r) => gainBadge(r.gainType) },
    { key: "count", header: "Lots", align: "right", render: (_v, r) => num(r.count) },
    { key: "gain", header: "Realised Gain / Loss", align: "right", render: (_v, r) => signed(r.gain) },
  ];

  const memberCols: DataTableColumn<MemberTaxRow>[] = [
    {
      key: "owner",
      header: "Member",
      render: (_v, r) => (
        <button type="button" onClick={() => go({ owner: r.owner, tab: "realised", rows: null })} className="text-left font-semibold text-ink hover:text-brand-blue">
          {r.owner}
          {r.pan && <span className="block text-xs font-normal text-muted">{r.pan}</span>}
        </button>
      ),
    },
    { key: "stcg", header: "STCG", align: "right", render: (_v, r) => signed(r.stcg) },
    { key: "ltcg", header: "LTCG", align: "right", render: (_v, r) => signed(r.ltcg) },
    { key: "intraday", header: "Intraday (speculative)", align: "right", render: (_v, r) => signed(r.intraday) },
    { key: "business", header: "F&O (business)", align: "right", render: (_v, r) => signed(r.business) },
    { key: "charges", header: "Charges", align: "right", render: (_v, r) => money(r.charges) },
    { key: "total", header: "Total realised", align: "right", render: (_v, r) => <span className="font-semibold">{signed(r.total)}</span> },
  ];
  const memberTotal = view.memberSummary.reduce(
    (t, r) => ({ ...t, stcg: t.stcg + r.stcg, ltcg: t.ltcg + r.ltcg, intraday: t.intraday + r.intraday, business: t.business + r.business, charges: t.charges + r.charges, total: t.total + r.total, lots: t.lots + r.lots }),
    { id: "total", owner: "Family total", pan: "", stcg: 0, ltcg: 0, intraday: 0, business: 0, charges: 0, total: 0, lots: 0 } as MemberTaxRow,
  );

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
    <div className={`space-y-6 transition-opacity ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      {/* Year and member: apply to every tab */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-xl sm:grid-cols-3">
          <Select label="Financial year" value={value("fy")} onChange={setFilter("fy")} options={[...opts.fy].reverse()} />
          <Select label="Member" value={value("owner")} onChange={setFilter("owner")} options={opts.owner} />
          <Select label="Stock" value={value("symbol")} onChange={setFilter("symbol")} options={opts.symbol} />
        </div>
        <Button variant="outline" href={exportHref()} download leftIcon={<Icon name="download" size={16} />}>
          CA Excel pack
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard label="Realised" value={formatCompactINR(kpi.realised)} tone={kpi.realised >= 0 ? "positive" : "negative"} sublabel={`${formatNumber(kpi.closedLots)} closed lots`} icon={<Icon name="funds" size={18} />} />
        <MetricCard label="STCG" value={formatCompactINR(kpi.stcg)} sublabel="Short-term, equity" icon={<Icon name="broker" size={18} />} />
        <MetricCard label="LTCG" value={formatCompactINR(kpi.ltcg)} sublabel="Long-term, equity" icon={<Icon name="funds" size={18} />} />
        <MetricCard label="Charges" value={formatCompactINR(kpi.charges)} sublabel="Allocated to sold lots" icon={<Icon name="tax" size={18} />} />
      </div>

      <nav className="fw-strip -mx-1 flex gap-1 overflow-x-auto border-b border-line px-1" aria-label="Tax Centre sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => go({ tab: t.key === "summary" ? null : t.key, rows: null })}
            className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium transition ${tab === t.key ? "border-brand-blue text-ink" : "border-transparent text-muted hover:text-ink"}`}
            aria-current={tab === t.key ? "page" : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "summary" && (
        <>
          <Card title="By member" description="Realised result by tax head for the selected year. F&O is business income; intraday equity is speculative. Click a member to see their lots." padded={false}>
            <DataTable columns={memberCols} rows={view.memberSummary.length > 1 ? [...view.memberSummary, memberTotal] : view.memberSummary} emptyMessage="No sales in this year." />
          </Card>
          <Card title="By year and type" padded={false}>
            <DataTable columns={realisedCols} rows={realisedSummary} emptyMessage="No realised gains for the current filters." />
          </Card>
          <p className="text-xs text-muted">
            Prepared for internal review and CA verification. Reconcile contract notes and the Angel ledger before filing.{" "}
            {pendingReview > 0 && <span className="text-amber-600">{formatNumber(pendingReview)} imported trades still await review.</span>}
          </p>
        </>
      )}

      {tab === "realised" && (
        <Card title="Sold lots" description="Each sale matched to its FIFO buy lot, newest first." padded={false}>
          <DataTable columns={closedCols} rows={filteredClosed} emptyMessage="No sold lots for the current filters." />
          {more(filteredClosed.length, totals.closedLots)}
        </Card>
      )}

      {tab === "unrealised" && (
        <Card title="Unrealised" description={`Open holdings at the last price. Unrealised gain ${formatPreciseINR(kpi.unrealised)} on priced rows.`} padded={false}>
          <DataTable columns={holdingCols} rows={filteredHoldings} emptyMessage="No holdings for the current filters." />
          {more(filteredHoldings.length, totals.holdings)}
        </Card>
      )}

      {tab === "lots" && (
        <Card title="Open lots" description={`${formatNumber(kpi.openLots)} FIFO buy lots still held, newest first.`} padded={false}>
          <DataTable columns={openCols} rows={filteredOpen} rowKey="buyTradeId" emptyMessage="No open lots." />
          {more(filteredOpen.length, totals.openLots)}
        </Card>
      )}

      {tab === "trades" && (
        <>
          <Card title="Trades" description="Every trade from Angel and imported statements, newest first." padded={false}>
            <DataTable columns={tradeCols} rows={filteredTrades} emptyMessage="No trades for the current filters." />
            {more(filteredTrades.length, totals.trades)}
          </Card>
          {batches.length > 0 && (
            <Card title="Import batches" padded={false}>
              <DataTable columns={batchCols} rows={batches} emptyMessage="No import batches." />
            </Card>
          )}
        </>
      )}

      {tab === "reports" && (
        <Card title="Reports" description="Downloads follow the year, member and stock chosen above.">
          <ul className="divide-y divide-line">
            {[
              { title: "CA Excel pack", text: "Summary by member, sold lots, unrealised holdings, open lots and trades in one workbook.", sheet: undefined },
              { title: "Capital gains schedule", text: "Sold lots with buy and sell dates, holding days, STCG/LTCG and charges, for the return.", sheet: "realised" },
              { title: "Broker-wise trade report", text: "Every trade by account and client code with charges and source.", sheet: "trades" },
              { title: "PAN-wise summary", text: "STCG, LTCG, intraday and F&O business income per member and PAN.", sheet: "summary" },
            ].map((r) => (
              <li key={r.title} className="flex flex-wrap items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-ink">{r.title}</span>
                  <span className="block text-sm text-muted">{r.text}</span>
                </span>
                <Button variant="outline" size="sm" href={exportHref(r.sheet)} download leftIcon={<Icon name="download" size={14} />}>
                  Excel
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
