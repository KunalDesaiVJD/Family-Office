import type { Metadata } from "next";

import { Card, DataTable, EmptyState, PageHeader, type DataTableColumn } from "@/components/ui";
import { StockAccountsAndOrder, StockPicker } from "@/components/tools/StockViewClient";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { getStockView, listHeldStocks, type StockLotRow, type StockTradeRow } from "@/server/data/stockView";

export const metadata: Metadata = { title: "Stock View" };

const SOURCE: Record<string, string> = {
  angel_api: "Angel fill",
  contract_note_pdf: "Contract note",
  excel_upload: "Trade report",
  csv_upload: "Trade report",
  manual_adjustment: "Entered by hand",
};

const tradeColumns: DataTableColumn<StockTradeRow>[] = [
  { key: "date", header: "Date", render: (v) => formatDate(String(v)) },
  { key: "account", header: "Account" },
  { key: "side", header: "Side", render: (v) => <span className={v === "BUY" ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{v === "BUY" ? "Bought" : "Sold"}</span> },
  { key: "quantity", header: "Qty", align: "right", render: (v) => formatNumber(Number(v)) },
  { key: "price", header: "Price", align: "right", render: (v) => formatNumber(Number(v), 2) },
  { key: "value", header: "Value", align: "right", render: (v) => formatINR(Number(v)) },
  { key: "charges", header: "Charges", align: "right", render: (v) => formatINR(Number(v)) },
  { key: "source", header: "From", render: (v) => <span className="text-xs text-muted">{SOURCE[String(v)] ?? String(v)}</span> },
];

const lotColumns: DataTableColumn<StockLotRow>[] = [
  { key: "buyDate", header: "Bought on", render: (v) => formatDate(String(v)) },
  { key: "account", header: "Account" },
  { key: "quantity", header: "Shares left", align: "right", render: (v) => formatNumber(Number(v)) },
  { key: "price", header: "Cost per share", align: "right", render: (v) => formatNumber(Number(v), 2) },
  { key: "cost", header: "Cost", align: "right", render: (v) => formatINR(Number(v)) },
  { key: "holdingDays", header: "Held", align: "right", render: (v) => (Number(v) > 365 ? <span className="text-emerald-700">{formatNumber(Number(v))} days · long term</span> : `${formatNumber(Number(v))} days`) },
];

export default async function StockViewPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  await requireSession();
  const { s } = await searchParams;
  const [held, view] = await Promise.all([listHeldStocks(), s ? getStockView(s) : Promise.resolve(null)]);
  const base = view?.base ?? "";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title={base ? `Stock View · ${base}` : "Stock View"}
        description="One share across every family demat: quantity in each account, every purchase and sale, cost price, and one order to several accounts at once."
      />
      <TradingToolsNav active={ROUTES.stockView} />
      <Card>
        <StockPicker held={held} current={base} />
      </Card>

      {!view && <EmptyState title="Choose a stock" description="Pick one the family holds, or search any NSE or BSE share to buy it across accounts." />}

      {view && !view.instrument && (
        <p role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-700">
          {base} is not in Angel&apos;s instrument list on the office PC, so prices and orders are not available. Its history is still shown below.
        </p>
      )}

      {view?.instrument && <StockAccountsAndOrder instrument={view.instrument} accounts={view.accounts} totals={view.totals} />}

      {view && (
        <>
          <Card padded={false} title="Shares still held, by purchase" description="Open purchase lots in first-in, first-out order: the cost price used for capital gains. Over 365 days is long term.">
            <DataTable columns={lotColumns} rows={view.lots} emptyMessage="No open purchases in our books for this stock." />
          </Card>
          <Card padded={false} title="Every purchase and sale" description="From contract notes, Angel trade reports and orders placed through the portal. Newest first.">
            <DataTable columns={tradeColumns} rows={view.trades} emptyMessage="No trades recorded for this stock yet. Import contract notes on the Trade Import screen." />
          </Card>
        </>
      )}
    </div>
  );
}
