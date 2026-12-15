import "server-only";

import { averageCost, baseSymbol, isSameStock, type StockKey } from "@/lib/portfolio/stockView";
import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { num } from "./mappers";
import { toInstrumentOption } from "./market";
import { getPortfolioData } from "./portfolio";
import type { InstrumentOption } from "./trading";

export interface StockAccountRow {
  brokerAccountId: string;
  account: string;
  canTrade: boolean;
  /** Angel's latest holding (demat + T1), or null when Angel has no holding row. */
  angelQty: number | null;
  angelAvg: number | null;
  /** Our FIFO books: open quantity and its average cost (buy price incl. charges / qty). */
  booksQty: number;
  booksAvg: number;
  invested: number;
  firstBought: string | null;
  lastTrade: string | null;
  realised: number;
}

export interface StockTradeRow {
  id: string;
  brokerAccountId: string;
  account: string;
  date: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  value: number;
  charges: number;
  source: string;
}

export interface StockLotRow {
  id: string;
  brokerAccountId: string;
  account: string;
  buyDate: string;
  quantity: number;
  price: number;
  cost: number;
  holdingDays: number;
}

export interface StockView {
  base: string;
  instrument: InstrumentOption | null;
  accounts: StockAccountRow[];
  trades: StockTradeRow[];
  lots: StockLotRow[];
  totals: { angelQty: number; booksQty: number; invested: number; avgCost: number; realised: number };
}

export interface HeldStock {
  base: string;
  quantity: number;
}

const DAY = 86_400_000;

/** Every stock the family holds (our books plus Angel's snapshot), largest first, for the picker. */
export async function listHeldStocks(): Promise<HeldStock[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const { ledger, brokerHoldings } = await getPortfolioData();
  const qty = new Map<string, number>();
  for (const h of ledger.familyHoldings) qty.set(baseSymbol(h.tradingSymbol), (qty.get(baseSymbol(h.tradingSymbol)) ?? 0) + h.quantity);
  for (const h of brokerHoldings) {
    const b = baseSymbol(h.tradingSymbol ?? "");
    if (b && !qty.has(b)) qty.set(b, h.quantity);
  }
  return [...qty.entries()].filter(([, q]) => q > 0).map(([base, quantity]) => ({ base, quantity })).sort((a, b) => a.base.localeCompare(b.base));
}

/** The NSE (else BSE) cash-market line for a stock, for prices and orders. */
export async function cashInstrument(base: string): Promise<InstrumentOption | null> {
  const rows = await getDb().brokerInstrument.findMany({
    where: { exchange: { in: ["NSE", "BSE"] }, OR: [{ symbol: `${base}-EQ` }, { symbol: base }, { name: base, instrumentType: "" }] },
    take: 10,
  });
  const pick = rows.find((r) => r.exchange === "NSE" && r.symbol === `${base}-EQ`) ?? rows.find((r) => r.exchange === "NSE") ?? rows[0];
  return pick ? toInstrumentOption(pick) : null;
}

export async function getStockView(symbol: string): Promise<StockView | null> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return null;
  const base = baseSymbol(symbol);
  if (!base) return null;
  const db = getDb();

  const [{ trades, ledger }, accounts, snapshots, instrument] = await Promise.all([
    getPortfolioData(),
    db.brokerAccount.findMany({ where: { tenantId }, orderBy: { ownerName: "asc" }, include: { member: { select: { name: true } } } }),
    latestHoldingsFor(tenantId),
    cashInstrument(base),
  ]);

  // ISINs seen under this symbol let renamed or BSE rows match too.
  const isins = new Set<string>();
  for (const t of trades) if (t.isin && baseSymbol(t.tradingSymbol) === base) isins.add(t.isin);
  for (const s of snapshots) if (s.isin && baseSymbol(s.symbol) === base) isins.add(s.isin);
  const key: StockKey = { base, isins };

  const label = new Map(accounts.map((a) => [a.id, `${a.member?.name ?? a.ownerName} · ${a.clientCode}`]));
  const myTrades = trades.filter((t) => isSameStock({ symbol: t.tradingSymbol, isin: t.isin }, key) && t.productType !== "INTRADAY");
  const myLots = ledger.openLots.filter((l) => isSameStock({ symbol: l.tradingSymbol, isin: l.isin }, key) && l.remainingQuantity > 0);
  const myClosed = ledger.closedLots.filter((l) => isSameStock({ symbol: l.tradingSymbol, isin: l.isin }, key));
  const mySnaps = snapshots.filter((s) => isSameStock({ symbol: s.symbol, isin: s.isin }, key));
  const now = Date.now();

  const lots: StockLotRow[] = myLots
    .map((l, i) => ({
      id: `${l.brokerAccountId}-${l.buyTradeId}-${i}`,
      brokerAccountId: l.brokerAccountId,
      account: label.get(l.brokerAccountId) ?? l.clientCode,
      buyDate: l.buyDate,
      quantity: l.remainingQuantity,
      // costValue covers the shares still open; add their share of the buy charges.
      price: (l.costValue + (l.buyCharges * l.remainingQuantity) / l.originalQuantity) / l.remainingQuantity,
      cost: l.costValue + (l.buyCharges * l.remainingQuantity) / l.originalQuantity,
      holdingDays: Math.max(0, Math.floor((now - Date.parse(l.buyDate)) / DAY)),
    }))
    .sort((a, b) => a.buyDate.localeCompare(b.buyDate));

  const rows: StockAccountRow[] = accounts.map((a) => {
    const aLots = lots.filter((l) => l.brokerAccountId === a.id);
    const aTrades = myTrades.filter((t) => t.brokerAccountId === a.id);
    const snap = mySnaps.filter((s) => s.brokerAccountId === a.id);
    const angelQty = snap.length ? snap.reduce((s, x) => s + x.quantity, 0) : null;
    const booksQty = aLots.reduce((s, l) => s + l.quantity, 0);
    return {
      brokerAccountId: a.id,
      account: label.get(a.id)!,
      canTrade: Boolean(a.credentialRef?.startsWith("vault:angel/")),
      angelQty,
      angelAvg: snap.length && angelQty ? snap.reduce((s, x) => s + x.quantity * x.avgPrice, 0) / angelQty : null,
      booksQty,
      booksAvg: averageCost(aLots),
      invested: aLots.reduce((s, l) => s + l.cost, 0),
      firstBought: aLots[0]?.buyDate ?? null,
      lastTrade: aTrades.length ? aTrades[aTrades.length - 1].tradeDateTime : null,
      realised: myClosed.filter((c) => c.brokerAccountId === a.id).reduce((s, c) => s + c.realisedGainLoss, 0),
    };
  });

  const tradeRows: StockTradeRow[] = myTrades
    .map((t) => ({
      id: t.id,
      brokerAccountId: t.brokerAccountId,
      account: label.get(t.brokerAccountId) ?? t.clientCode,
      date: t.tradeDateTime,
      side: t.transactionType,
      quantity: t.quantity,
      price: t.price,
      value: t.grossAmount,
      charges: t.totalCharges,
      source: t.source,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const booksQty = lots.reduce((s, l) => s + l.quantity, 0);
  const invested = lots.reduce((s, l) => s + l.cost, 0);
  return {
    base,
    instrument,
    accounts: rows,
    trades: tradeRows,
    lots,
    totals: {
      angelQty: rows.reduce((s, r) => s + (r.angelQty ?? 0), 0),
      booksQty,
      invested,
      avgCost: booksQty > 0 ? invested / booksQty : 0,
      realised: rows.reduce((s, r) => s + r.realised, 0),
    },
  };
}

async function latestHoldingsFor(tenantId: string) {
  const db = getDb();
  const latest = await db.holdingSnapshot.groupBy({ by: ["brokerAccountId"], where: { tenantId }, _max: { asOf: true } });
  if (latest.length === 0) return [];
  const rows = await db.holdingSnapshot.findMany({
    where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf ?? undefined })) },
    include: { instrument: { select: { symbol: true, isin: true } } },
  });
  return rows.map((r) => ({
    brokerAccountId: r.brokerAccountId,
    symbol: r.instrument.symbol,
    isin: r.instrument.isin,
    quantity: num(r.quantity),
    avgPrice: num(r.avgPrice),
    ltp: num(r.ltp),
  }));
}

export interface StockOrderRow {
  id: string;
  account: string;
  side: "BUY" | "SELL";
  quantity: number;
  filled: number;
  limitPrice: number | null;
  averagePrice: number | null;
  status: string;
  reason: string;
  at: string;
}

/** The latest orders for one share across every family account. */
export async function getStockOrders(symbol: string): Promise<StockOrderRow[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const base = baseSymbol(symbol);
  const rows = await getDb().order.findMany({
    where: { tenantId, symbol: { in: [base, `${base}-EQ`, `${base}-BE`] } },
    orderBy: { createdAt: "desc" },
    take: 25,
    include: { brokerAccount: { select: { ownerName: true, clientCode: true, member: { select: { name: true } } } } },
  });
  return rows.map((o) => ({
    id: o.id,
    account: `${o.brokerAccount.member?.name ?? o.brokerAccount.ownerName} · ${o.brokerAccount.clientCode}`,
    side: o.side,
    quantity: num(o.quantity),
    filled: num(o.filledQuantity),
    limitPrice: o.limitPrice === null ? null : num(o.limitPrice),
    averagePrice: o.averagePrice === null ? null : num(o.averagePrice),
    status: o.status,
    reason: o.statusReason ?? o.brokerStatusText ?? "",
    at: (o.placedAt ?? o.createdAt).toISOString(),
  }));
}
