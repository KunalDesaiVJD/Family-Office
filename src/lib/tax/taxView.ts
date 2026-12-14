import { getFinancialYear } from "@/lib/portfolio/financialYear";
import type { ClosedLot, GainType, HoldingRow, NormalizedTrade, OpenLot } from "@/lib/portfolio/types";

/**
 * Tax Centre filtering, totals and paging, done on the office server so the
 * browser receives only the totals and the first rows of each table instead
 * of every trade and lot (2.4 MB on 14 Dec 2026).
 */

export const TAX_FILTER_KEYS = ["fy", "owner", "pan", "broker", "client", "symbol", "isin", "gainType", "source"] as const;
export type TaxFilterKey = (typeof TAX_FILTER_KEYS)[number];
export type TaxFilters = Partial<Record<TaxFilterKey, string>>;

export const TAX_PAGE_ROWS = 100;
export const TAX_MAX_ROWS = 5000;

export interface RealisedSummaryRow {
  id: string;
  financialYear: string;
  gainType: GainType;
  gain: number;
  count: number;
}

export interface TaxView {
  hasData: boolean;
  kpi: { realised: number; stcg: number; ltcg: number; charges: number; unrealised: number; openLots: number; closedLots: number };
  options: Record<TaxFilterKey, string[]>;
  realisedSummary: RealisedSummaryRow[];
  holdings: (HoldingRow & { id: string })[];
  openLots: OpenLot[];
  closedLots: ClosedLot[];
  trades: NormalizedTrade[];
  totals: { holdings: number; openLots: number; closedLots: number; trades: number };
  limit: number;
}

function uniq(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
}

/** Read filters and the row limit from page search params. */
export function parseTaxParams(sp: Record<string, string | string[] | undefined>): { filters: TaxFilters; limit: number } {
  const filters: TaxFilters = {};
  for (const k of TAX_FILTER_KEYS) {
    const v = sp[k];
    const s = Array.isArray(v) ? v[0] : v;
    if (s && s !== "all") filters[k] = s;
  }
  const raw = Number(Array.isArray(sp.rows) ? sp.rows[0] : sp.rows);
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), TAX_MAX_ROWS) : TAX_PAGE_ROWS;
  return { filters, limit };
}

export function buildTaxView(
  input: { closedLots: ClosedLot[]; openLots: OpenLot[]; holdings: HoldingRow[]; trades: NormalizedTrade[] },
  filters: TaxFilters,
  limit: number = TAX_PAGE_ROWS,
): TaxView {
  const eq = (v: string | undefined, k: TaxFilterKey) => !filters[k] || (v ?? "") === filters[k];

  const closed = input.closedLots.filter(
    (l) =>
      eq(l.financialYear, "fy") && eq(l.accountOwner, "owner") && eq(l.panId, "pan") && eq(l.brokerAccountId, "broker") &&
      eq(l.clientCode, "client") && eq(l.tradingSymbol, "symbol") && eq(l.isin, "isin") && eq(l.gainType, "gainType"),
  );
  const open = input.openLots.filter(
    (l) =>
      eq(l.accountOwner, "owner") && eq(l.panId, "pan") && eq(l.brokerAccountId, "broker") && eq(l.clientCode, "client") &&
      eq(l.tradingSymbol, "symbol") && eq(l.isin, "isin"),
  );
  const holdings = input.holdings
    .filter(
      (h) =>
        eq(h.accountOwner, "owner") && eq(h.panId, "pan") && eq(h.brokerAccountId, "broker") && eq(h.clientCode, "client") &&
        eq(h.tradingSymbol, "symbol") && eq(h.isin, "isin"),
    )
    .map((h) => ({ ...h, id: `${h.brokerAccountId ?? ""}|${h.clientCode ?? ""}|${h.isin}` }));
  const trades = input.trades.filter(
    (t) =>
      (!filters.fy || getFinancialYear(t.tradeDateTime).key === filters.fy) && eq(t.accountOwner, "owner") &&
      eq(t.panId, "pan") && eq(t.brokerAccountId, "broker") && eq(t.clientCode, "client") && eq(t.tradingSymbol, "symbol") &&
      eq(t.isin, "isin") && eq(t.source, "source"),
  );

  let realised = 0;
  let stcg = 0;
  let ltcg = 0;
  let charges = 0;
  const summary = new Map<string, RealisedSummaryRow>();
  for (const l of closed) {
    realised += l.realisedGainLoss;
    charges += l.allocatedBuyCharges + l.allocatedSellCharges;
    if (l.gainType === "STCG") stcg += l.realisedGainLoss;
    else if (l.gainType === "LTCG") ltcg += l.realisedGainLoss;
    const key = `${l.financialYear}|${l.gainType}`;
    const row = summary.get(key) ?? { id: key, financialYear: l.financialYear, gainType: l.gainType, gain: 0, count: 0 };
    row.gain += l.realisedGainLoss;
    row.count += 1;
    summary.set(key, row);
  }
  const unrealised = holdings.filter((h) => h.priceStatus === "priced").reduce((s, h) => s + (h.unrealisedGain ?? 0), 0);

  const { closedLots: cl, openLots: ol } = input;
  const options: Record<TaxFilterKey, string[]> = {
    fy: uniq(cl.map((l) => l.financialYear)),
    owner: uniq([...cl.map((l) => l.accountOwner), ...ol.map((l) => l.accountOwner)]),
    pan: uniq([...cl.map((l) => l.panId), ...ol.map((l) => l.panId)]),
    broker: uniq([...cl.map((l) => l.brokerAccountId), ...ol.map((l) => l.brokerAccountId)]),
    client: uniq([...cl.map((l) => l.clientCode), ...ol.map((l) => l.clientCode)]),
    symbol: uniq([...cl.map((l) => l.tradingSymbol), ...ol.map((l) => l.tradingSymbol)]),
    isin: uniq([...cl.map((l) => l.isin), ...ol.map((l) => l.isin)]),
    gainType: uniq(cl.map((l) => l.gainType)),
    source: uniq(input.trades.map((t) => t.source)),
  };

  // Newest first for the long lists, so the first page is the relevant one.
  const byDateDesc = <T,>(get: (x: T) => string) => (a: T, b: T) => get(b).localeCompare(get(a));

  return {
    hasData: cl.length > 0 || ol.length > 0,
    kpi: { realised, stcg, ltcg, charges, unrealised, openLots: open.length, closedLots: closed.length },
    options,
    realisedSummary: [...summary.values()].sort((a, b) => a.financialYear.localeCompare(b.financialYear)),
    holdings: holdings.slice(0, limit),
    openLots: [...open].sort(byDateDesc((l: OpenLot) => l.buyDate)).slice(0, limit),
    closedLots: [...closed].sort(byDateDesc((l: ClosedLot) => l.sellDate)).slice(0, limit),
    trades: [...trades].sort(byDateDesc((t: NormalizedTrade) => t.tradeDateTime)).slice(0, limit),
    totals: { holdings: holdings.length, openLots: open.length, closedLots: closed.length, trades: trades.length },
    limit,
  };
}
