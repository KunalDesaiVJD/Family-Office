import ExcelJS from "exceljs";

import { buildTaxView, parseTaxParams } from "@/lib/tax/taxView";
import { getSession } from "@/server/auth/session";
import { getPortfolioData } from "@/server/data/portfolio";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MONEY = "#,##,##0.00";
const QTY = "#,##,##0.####";

type Col = { header: string; key: string; width: number; numFmt?: string };

function sheet(wb: ExcelJS.Workbook, name: string, cols: Col[], rows: Record<string, unknown>[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width, style: c.numFmt ? { numFmt: c.numFmt } : {} }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  return ws;
}

const day = (iso: string) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso) : null);

/**
 * Tax Centre downloads. With no sheet: the full CA pack. sheet=summary,
 * realised or trades: that one schedule. Follows the screen's filters.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const url = new URL(request.url);
  const sp = Object.fromEntries(url.searchParams.entries());
  const only = sp.sheet ?? "";
  const { filters } = parseTaxParams(sp);
  const { ledger, trades } = await getPortfolioData();
  if (!sp.fy) {
    const latest = ledger.closedLots.map((l) => l.financialYear).sort().at(-1);
    if (latest) filters.fy = latest;
  }
  const v = buildTaxView(
    { closedLots: ledger.closedLots, openLots: ledger.openLots, holdings: ledger.accountHoldings, trades },
    filters,
    Number.MAX_SAFE_INTEGER,
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = "Family Wealth OS";
  const want = (s: string) => !only || only === s;

  if (want("summary")) {
    sheet(
      wb,
      "Summary by member",
      [
        { header: "Member", key: "owner", width: 28 },
        { header: "PAN", key: "pan", width: 14 },
        { header: "STCG", key: "stcg", width: 16, numFmt: MONEY },
        { header: "LTCG", key: "ltcg", width: 16, numFmt: MONEY },
        { header: "Intraday (speculative)", key: "intraday", width: 20, numFmt: MONEY },
        { header: "F&O (business income)", key: "business", width: 20, numFmt: MONEY },
        { header: "Charges", key: "charges", width: 14, numFmt: MONEY },
        { header: "Total realised", key: "total", width: 16, numFmt: MONEY },
        { header: "Sold lots", key: "lots", width: 10 },
      ],
      v.memberSummary.map((r) => ({ ...r })),
    );
  }
  if (want("realised")) {
    sheet(
      wb,
      "Capital gains",
      [
        { header: "Member", key: "accountOwner", width: 24 },
        { header: "PAN", key: "panId", width: 14 },
        { header: "Client code", key: "clientCode", width: 12 },
        { header: "Stock", key: "tradingSymbol", width: 16 },
        { header: "ISIN", key: "isin", width: 14 },
        { header: "Qty", key: "quantitySold", width: 10, numFmt: QTY },
        { header: "Buy date", key: "buyDate", width: 12, numFmt: "dd-mmm-yyyy" },
        { header: "Buy price", key: "buyPrice", width: 12, numFmt: MONEY },
        { header: "Sell date", key: "sellDate", width: 12, numFmt: "dd-mmm-yyyy" },
        { header: "Sell price", key: "sellPrice", width: 12, numFmt: MONEY },
        { header: "Days held", key: "holdingDays", width: 10 },
        { header: "Type", key: "gainType", width: 10 },
        { header: "Charges", key: "charges", width: 12, numFmt: MONEY },
        { header: "Gain / loss", key: "realisedGainLoss", width: 14, numFmt: MONEY },
        { header: "FY", key: "financialYear", width: 10 },
      ],
      v.closedLots.map((l) => ({
        ...l,
        buyDate: day(l.buyDate),
        sellDate: day(l.sellDate),
        charges: l.allocatedBuyCharges + l.allocatedSellCharges,
      })),
    );
  }
  if (!only) {
    sheet(
      wb,
      "Unrealised",
      [
        { header: "Member", key: "accountOwner", width: 24 },
        { header: "Client code", key: "clientCode", width: 12 },
        { header: "Stock", key: "tradingSymbol", width: 16 },
        { header: "ISIN", key: "isin", width: 14 },
        { header: "Qty", key: "quantity", width: 10, numFmt: QTY },
        { header: "Avg cost", key: "avgCost", width: 12, numFmt: MONEY },
        { header: "Invested", key: "investedValue", width: 14, numFmt: MONEY },
        { header: "Last price", key: "latestPrice", width: 12, numFmt: MONEY },
        { header: "Market value", key: "marketValue", width: 14, numFmt: MONEY },
        { header: "Unrealised", key: "unrealisedGain", width: 14, numFmt: MONEY },
      ],
      v.holdings.map((h) => ({ ...h })),
    );
    sheet(
      wb,
      "Open lots",
      [
        { header: "Member", key: "accountOwner", width: 24 },
        { header: "Client code", key: "clientCode", width: 12 },
        { header: "Stock", key: "tradingSymbol", width: 16 },
        { header: "Buy date", key: "buyDate", width: 12, numFmt: "dd-mmm-yyyy" },
        { header: "Open qty", key: "remainingQuantity", width: 10, numFmt: QTY },
        { header: "Buy price", key: "buyPrice", width: 12, numFmt: MONEY },
        { header: "Cost", key: "costValue", width: 14, numFmt: MONEY },
      ],
      v.openLots.map((l) => ({ ...l, buyDate: day(l.buyDate) })),
    );
  }
  if (want("trades")) {
    sheet(
      wb,
      "Trades",
      [
        { header: "Date", key: "date", width: 18, numFmt: "dd-mmm-yyyy hh:mm" },
        { header: "Member", key: "accountOwner", width: 24 },
        { header: "Client code", key: "clientCode", width: 12 },
        { header: "Exchange", key: "exchange", width: 9 },
        { header: "Stock", key: "tradingSymbol", width: 16 },
        { header: "Side", key: "transactionType", width: 6 },
        { header: "Qty", key: "quantity", width: 10, numFmt: QTY },
        { header: "Price", key: "price", width: 12, numFmt: MONEY },
        { header: "Charges", key: "totalCharges", width: 12, numFmt: MONEY },
        { header: "Net amount", key: "netAmount", width: 14, numFmt: MONEY },
        { header: "Order id", key: "orderId", width: 18 },
        { header: "Contract note", key: "contractNoteNumber", width: 16 },
        { header: "Source", key: "source", width: 12 },
      ],
      v.trades.map((t) => ({ ...t, date: day(t.tradeDateTime) })),
    );
  }

  const parts = ["tax", only || "ca-pack", filters.fy ? `fy${filters.fy}` : "all-years", filters.owner?.toLowerCase().replace(/[^a-z0-9]+/g, "-")].filter(Boolean);
  const body = await wb.xlsx.writeBuffer();
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${parts.join("_")}.xlsx"`,
    },
  });
}
