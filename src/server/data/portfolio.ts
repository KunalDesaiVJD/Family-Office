import "server-only";

import { cache } from "react";

import { buildPortfolioLedger } from "@/lib/portfolio/holdingsLedger";
import { runHoldingReconciliation } from "@/lib/portfolio/reconciliationEngine";
import { normalizeTrades } from "@/lib/portfolio/tradeNormalizer";
import type {
  BrokerHolding,
  ImportedTrade,
  NormalizedTrade,
  PortfolioHoldingLedger,
  PriceMap,
  ReconciliationException,
  ReconciliationRun,
  TradeImportBatch,
} from "@/lib/portfolio/types";
import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { iso, num } from "./mappers";
import { getBrokerTrades } from "./brokerStatements";

export interface PortfolioData {
  trades: NormalizedTrade[];
  ledger: PortfolioHoldingLedger;
  brokerHoldings: BrokerHolding[];
}

const EMPTY_LEDGER = buildPortfolioLedger([], {});

/**
 * The FIFO ledger is rebuilt only when its inputs change, not on every page
 * load. A cheap fingerprint (row counts and latest update times of trades,
 * holding snapshots and broker accounts) is checked on each request; this
 * also catches trades written by the Angel engine in its own process.
 */
const ledgerMemo = new Map<string, { fingerprint: string; data: PortfolioData }>();

async function portfolioFingerprint(tenantId: string): Promise<string> {
  const db = getDb();
  const where = { tenantId };
  // Imported statements (contract notes, trade reports) change the books too.
  const [t, h, b, s] = await Promise.all([
    db.trade.aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } }),
    db.holdingSnapshot.aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } }),
    db.brokerAccount.aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } }),
    db.brokerTrade.aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } }),
  ]);
  return [t, h, b, s].map((a) => `${a._count._all}:${a._max.updatedAt?.getTime() ?? 0}`).join("|");
}

/**
 * Runs the FIFO engine over every trade stored for the tenant, priced at the
 * last LTP the office-server sync stored. Cached per request so the Tax
 * Centre, Reconciliation Centre and Dashboard share one computation, and kept
 * between requests until the fingerprint changes.
 */
export const getPortfolioData = cache(async (): Promise<PortfolioData> => {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return { trades: [], ledger: EMPTY_LEDGER, brokerHoldings: [] };
  const fingerprint = await portfolioFingerprint(tenantId);
  const memo = ledgerMemo.get(tenantId);
  if (memo && memo.fingerprint === fingerprint) return memo.data;
  const data = await buildPortfolioData(tenantId);
  ledgerMemo.set(tenantId, { fingerprint, data });
  return data;
});

async function buildPortfolioData(tenantId: string): Promise<PortfolioData> {
  const db = getDb();

  const [rows, snapshots, brokerTrades] = await Promise.all([
    db.trade.findMany({
      where: { tenantId },
      orderBy: { tradedAt: "asc" },
      include: {
        instrument: { select: { isin: true, exchange: true } },
        order: { select: { brokerOrderId: true, exchange: true } },
        brokerAccount: { include: { member: { select: { id: true, panProfileId: true } } } },
      },
    }),
    latestSnapshots(tenantId),
    getBrokerTrades(),
  ]);

  // Angel's statements and SmartAPI fills (cash segment only: F&O is business
  // income, not capital gains), plus any portal fill they do not have yet.
  const knownFills = new Set(brokerTrades.map((t) => `${t.brokerAccountId}|${t.tradeNo}`));
  const fromStatements: ImportedTrade[] = brokerTrades
    .filter((t) => t.product !== "FNO")
    .map((t) => ({
      tenantId,
      familyMemberId: t.memberId,
      panId: t.panId,
      brokerAccountId: t.brokerAccountId,
      clientCode: t.clientCode,
      accountOwner: t.account,
      tradeDateTime: `${t.tradeDate}T${t.tradeTime || "09:15:00"}+05:30`,
      tradeDate: t.tradeDate,
      orderId: t.orderNo || `${t.source}-${t.id}`,
      tradeId: t.tradeNo || t.id,
      exchange: t.exchange || "NSE",
      tradingSymbol: t.symbol,
      isin: t.isin || undefined,
      buySell: t.side,
      productType: t.product === "INTRADAY" ? "INTRADAY" : "DELIVERY",
      quantity: t.quantity,
      price: t.price,
      grossAmount: t.value,
      brokerage: t.brokerage,
      otherCharges: t.otherCharges,
      contractNoteNumber: t.contractNoteNo || undefined,
      source: t.source === "SMARTAPI" ? "angel_api" : t.source === "CONTRACT_NOTE" ? "contract_note_pdf" : "excel_upload",
    }));

  const imported: ImportedTrade[] = rows.filter((t) => !knownFills.has(`${t.brokerAccountId}|${t.externalId ?? ""}`)).map((t) => ({
    tenantId,
    familyMemberId: t.brokerAccount.member?.id ?? "",
    panId: t.brokerAccount.member?.panProfileId ?? "",
    brokerAccountId: t.brokerAccountId,
    clientCode: t.brokerAccount.clientCode,
    accountOwner: t.brokerAccount.ownerName,
    tradeDateTime: iso(t.tradedAt),
    orderId: t.order.brokerOrderId ?? t.orderId,
    tradeId: t.externalId ?? t.id,
    exchange: t.order.exchange ?? t.instrument?.exchange ?? "NSE",
    tradingSymbol: t.symbol,
    isin: t.instrument?.isin ?? undefined,
    buySell: t.side,
    quantity: num(t.quantity),
    price: num(t.price),
    grossAmount: num(t.value),
    otherCharges: num(t.charges),
    source: "angel_api",
  }));
  const trades = normalizeTrades([...fromStatements, ...imported]);

  const prices: PriceMap = {};
  for (const s of snapshots) if (s.isin) prices[s.isin] = s.ltp;

  return {
    trades,
    ledger: trades.length ? buildPortfolioLedger(trades, prices) : EMPTY_LEDGER,
    brokerHoldings: snapshots
      .filter((s) => s.isin)
      .map((s) => ({
        tenantId,
        brokerAccountId: s.brokerAccountId,
        clientCode: s.clientCode,
        accountOwner: s.accountOwner,
        isin: s.isin as string,
        tradingSymbol: s.symbol,
        quantity: s.quantity,
      })),
  };
}

async function latestSnapshots(tenantId: string) {
  const db = getDb();
  const latest = await db.holdingSnapshot.groupBy({
    by: ["brokerAccountId"],
    where: { tenantId },
    _max: { asOf: true },
  });
  if (latest.length === 0) return [];
  const rows = await db.holdingSnapshot.findMany({
    where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf ?? undefined })) },
    include: { instrument: true, brokerAccount: { select: { clientCode: true, ownerName: true } } },
  });
  return rows.map((r) => ({
    brokerAccountId: r.brokerAccountId,
    clientCode: r.brokerAccount.clientCode,
    accountOwner: r.brokerAccount.ownerName,
    isin: r.instrument.isin,
    symbol: r.instrument.symbol,
    quantity: num(r.quantity),
    ltp: num(r.ltp),
  }));
}

/**
 * Holding reconciliation, computed on request: Angel's last stored holdings
 * against the internal FIFO ledger. Runs only when both sides have data.
 */
export async function getReconciliation(): Promise<{
  runs: ReconciliationRun[];
  exceptions: ReconciliationException[];
  lastRunAt: string;
}> {
  const tenantId = await getCurrentTenantId();
  const { ledger, brokerHoldings, trades } = await getPortfolioData();
  if (!tenantId || brokerHoldings.length === 0 || trades.length === 0) {
    return { runs: [], exceptions: [], lastRunAt: "" };
  }
  const now = new Date().toISOString();
  const outcome = runHoldingReconciliation(brokerHoldings, ledger.accountHoldings, {
    runId: `recon_holdings_${now.slice(0, 10)}`,
    tenantId,
    now,
  });
  return { runs: [outcome.run], exceptions: outcome.exceptions, lastRunAt: now };
}

/** Trade import batches are not stored yet (Phase 2 importers). */
export async function listImportBatches(): Promise<TradeImportBatch[]> {
  return [];
}
