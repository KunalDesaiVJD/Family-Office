import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, EmptyState, PageHeader, type DataTableColumn } from "@/components/ui";
import { StockMarketPanel } from "@/components/stock/StockMarketPanel";
import { ORDER_STATUS } from "@/lib/trading/orderStatus";
import type { DbOrderStatus } from "@/lib/trading/angelRules";
import { formatDateTime } from "@/lib/format";
import { StockAccountsAndOrder, StockPicker } from "@/components/tools/StockViewClient";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { requireSession } from "@/server/auth/session";
import { getStockOrders, getStockView, listHeldStocks, type StockLotRow, type StockOrderRow, type StockTradeRow } from "@/server/data/stockView";
import { getMarketData } from "@/server/data/market";
import { pct, signed, tone } from "@/components/trading/terminal/format";
import Link from "next/link";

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

const orderColumns: DataTableColumn<StockOrderRow>[] = [
  { key: "at", header: "Time", render: (v) => <span className="text-muted">{formatDateTime(String(v))}</span> },
  { key: "account", header: "Account" },
  { key: "side", header: "Side", render: (v) => <span className={v === "BUY" ? "font-semibold text-up" : "font-semibold text-down"}>{v === "BUY" ? "Buy" : "Sell"}</span> },
  { key: "quantity", header: "Qty (filled)", align: "right", render: (_v, r) => `${formatNumber(r.quantity)}${r.filled ? ` (${formatNumber(r.filled)})` : ""}` },
  { key: "limitPrice", header: "Limit / avg", align: "right", render: (_v, r) => `${r.limitPrice === null ? "–" : formatNumber(r.limitPrice, 2)}${r.averagePrice ? ` / ${formatNumber(r.averagePrice, 2)}` : ""}` },
  {
    key: "status",
    header: "Status",
    render: (_v, r) => {
      const st = ORDER_STATUS[r.status as DbOrderStatus] ?? { label: r.status, tone: "neutral" as const };
      return (
        <div>
          <Badge tone={st.tone} dot>{st.label}</Badge>
          {r.reason && <div className="mt-1 max-w-[22rem] text-xs text-muted">{r.reason}</div>}
        </div>
      );
    },
  },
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
  const { user, tenant } = await requireSession();
  const { s } = await searchParams;
  const [held, view, orders, market] = await Promise.all([
    listHeldStocks(),
    s ? getStockView(s) : Promise.resolve(null),
    s ? getStockOrders(s) : Promise.resolve([] as StockOrderRow[]),
    s ? Promise.resolve(null) : getMarketData(tenant.id, user.id).catch(() => null),
  ]);
  // Family holdings at the latest Angel prices, one row per share across all demats.
  const bySymbol = new Map<string, { symbol: string; quantity: number; current: number; invested: number; accounts: Set<string> }>();
  for (const h of market?.holdings ?? []) {
    const row = bySymbol.get(h.symbol) ?? { symbol: h.symbol, quantity: 0, current: 0, invested: 0, accounts: new Set<string>() };
    row.quantity += h.quantity;
    row.current += h.current;
    row.invested += h.invested;
    row.accounts.add(h.account);
    bySymbol.set(h.symbol, row);
  }
  const family = [...bySymbol.values()].sort((a, b) => b.current - a.current);
  const familyValue = family.reduce((t, r) => t + r.current, 0);
  const familyCost = family.reduce((t, r) => t + r.invested, 0);
  const base = view?.base ?? "";

  return (
    <div className="space-y-6">
      {view ? (
        <PageHeader
          eyebrow="Stock"
          title={base}
          description="This share across every family account: price, chart, who holds it at what cost, orders, and one order to several accounts. Orders go to Angel only from the office PC."
          actions={
            <Button variant="outline" href={ROUTES.stockView}>
              All family holdings
            </Button>
          }
        />
      ) : (
        <>
          <PageHeader
            eyebrow="Broker Hub · Trading tools"
            title="Stock View"
            description="One share across every family demat: quantity in each account, every purchase and sale, cost price, and one order to several accounts at once."
          />
          <TradingToolsNav active={ROUTES.stockView} />
        </>
      )}
      {view?.instrument && <StockMarketPanel instrument={view.instrument} base={base} />}
      {!view && (
        <Card>
          <StockPicker held={held} current={base} />
        </Card>
      )}

      {!view && family.length > 0 && (
        <Card padded={false} title="Family holdings" description={`${family.length} shares across every demat · ${formatINR(familyValue)} at Angel prices · gain ${signed(familyValue - familyCost)}${familyCost ? ` (${pct(((familyValue - familyCost) / familyCost) * 100)})` : ""}`}>
          <ul className="divide-y divide-line">
            {family.map((r) => (
              <li key={r.symbol}>
                <Link href={`${ROUTES.stockView}?s=${encodeURIComponent(r.symbol)}`} className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-raised sm:px-7">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-ink">{r.symbol}</span>
                    <span className="block text-xs text-muted">
                      {formatNumber(r.quantity)} shares · {r.accounts.size} {r.accounts.size === 1 ? "account" : "accounts"}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-[15px] font-semibold text-ink">{formatINR(r.current)}</span>
                    <span className={`text-xs font-medium ${tone(r.current - r.invested)}`}>
                      {signed(r.current - r.invested)}
                      {r.invested ? ` (${pct(((r.current - r.invested) / r.invested) * 100)})` : ""}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!view && family.length === 0 && <EmptyState title="Choose a stock" description="Pick one the family holds, or search any NSE or BSE share to buy it across accounts." />}

      {view && !view.instrument && (
        <p role="alert" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-700">
          {base} is not in Angel&apos;s instrument list on the office PC, so prices and orders are not available. Its history is still shown below.
        </p>
      )}

      {view?.instrument && <StockAccountsAndOrder instrument={view.instrument} accounts={view.accounts} totals={view.totals} />}

      {view && (
        <>
          <Card padded={false} title="Orders" description="The latest orders for this share in every family account, with Angel's reason for any rejection.">
            <DataTable columns={orderColumns} rows={orders} emptyMessage="No orders for this share yet." />
          </Card>
          <Card padded={false} title="Shares still held, by purchase" description="Open purchase lots in first-in, first-out order: the cost price used for capital gains. Over 365 days is long term.">
            <DataTable columns={lotColumns} rows={view.lots} emptyMessage="No open purchases in our books for this stock." />
          </Card>
          <Card padded={false} title="Every purchase and sale" description="From contract notes, Angel trade reports and orders placed through the portal. Newest first.">
            <DataTable columns={tradeColumns} rows={view.trades} emptyMessage="No trades recorded for this stock yet. Import contract notes on the Trade Import screen." />
          </Card>
          <Card title="Another share">
            <StockPicker held={held} current={base} />
          </Card>
        </>
      )}
    </div>
  );
}
