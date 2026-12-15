import "server-only";

import { cache } from "react";

import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { day, iso, num } from "./mappers";
import type {
  BrokerDividendRow,
  BrokerPnlStatementRow,
  BrokerRealisedRow,
  BrokerStatementFile,
  BrokerTradeRow,
  BrokerLedgerRow,
} from "@/types/brokerStatements";

/**
 * Angel's own statements (contract notes, ledger, trade report, tax P&L) and
 * SmartAPI fills, as imported by the office PC. Read-only here.
 */

const accountLabels = cache(async (tenantId: string) => {
  const rows = await getDb().brokerAccount.findMany({
    where: { tenantId },
    select: { id: true, ownerName: true, clientCode: true, member: { select: { id: true, name: true, panProfileId: true } } },
  });
  return new Map(rows.map((r) => [r.id, r]));
});

/**
 * Symbol and ISIN pairs known from Angel's tax P&L, dividends and the
 * instrument list, so trade-report rows (symbol only) and contract-note rows
 * (ISIN and company name) line up under one symbol and ISIN.
 */
const symbolIsinMaps = cache(async (tenantId: string) => {
  const db = getDb();
  const [realised, dividends, instruments] = await Promise.all([
    db.brokerRealisedPnl.findMany({ where: { tenantId, isin: { not: null } }, select: { symbol: true, isin: true }, distinct: ["isin"] }),
    db.brokerDividend.findMany({ where: { tenantId, isin: { not: null } }, select: { symbol: true, isin: true }, distinct: ["isin"] }),
    db.instrument.findMany({ where: { isin: { not: null } }, select: { symbol: true, isin: true } }),
  ]);
  const bySymbol = new Map<string, string>();
  const byIsin = new Map<string, string>();
  for (const r of [...instruments, ...dividends, ...realised]) {
    const symbol = r.symbol.toUpperCase().replace(/-(EQ|BE)$/, "");
    if (!r.isin) continue;
    bySymbol.set(symbol, r.isin);
    byIsin.set(r.isin, symbol);
  }
  return { bySymbol, byIsin };
});

/**
 * Every trade Angel reported, one row per fill where a contract note or
 * SmartAPI has it, else the trade report's daily average rows. A day that
 * has fills never also shows the daily rows.
 */
export const getBrokerTrades = cache(async (): Promise<BrokerTradeRow[]> => {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const db = getDb();
  const [rows, labels, maps] = await Promise.all([
    db.brokerTrade.findMany({ where: { tenantId }, orderBy: [{ tradeDate: "desc" }, { tradeTime: "desc" }] }),
    accountLabels(tenantId),
    symbolIsinMaps(tenantId),
  ]);
  const fillDays = new Set(rows.filter((r) => r.source !== "TRADE_SUMMARY").map((r) => `${r.brokerAccountId}|${day(r.tradeDate)}`));
  return rows
    .filter((r) => r.source !== "TRADE_SUMMARY" || !fillDays.has(`${r.brokerAccountId}|${day(r.tradeDate)}`))
    .map((r) => {
      const account = labels.get(r.brokerAccountId);
      const isin = r.isin ?? (r.product === "FNO" ? undefined : maps.bySymbol.get(r.symbol.toUpperCase()));
      const symbol = (isin && maps.byIsin.get(isin)) || r.symbol;
      return {
        id: r.id,
        brokerAccountId: r.brokerAccountId,
        account: account?.ownerName ?? r.brokerAccountId,
        clientCode: account?.clientCode ?? "",
        memberId: account?.member?.id ?? "",
        panId: account?.member?.panProfileId ?? "",
        tradeDate: day(r.tradeDate),
        tradeTime: r.tradeTime ?? "",
        exchange: r.exchange,
        segment: r.segment,
        product: r.product,
        symbol,
        isin: isin ?? "",
        side: r.side,
        quantity: num(r.quantity),
        price: num(r.price),
        value: num(r.value),
        brokerage: num(r.brokerage),
        otherCharges: num(r.otherCharges),
        orderNo: r.orderNo ?? "",
        tradeNo: r.tradeNo ?? "",
        contractNoteNo: r.contractNoteNo ?? "",
        source: r.source,
      };
    });
});

export async function getBrokerLedger(): Promise<BrokerLedgerRow[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const db = getDb();
  const [rows, labels] = await Promise.all([
    db.brokerLedgerEntry.findMany({ where: { tenantId }, orderBy: [{ entryDate: "desc" }, { sequence: "desc" }] }),
    accountLabels(tenantId),
  ]);
  return rows.map((r) => ({
    id: r.id,
    account: labels.get(r.brokerAccountId)?.ownerName ?? r.brokerAccountId,
    book: r.book,
    date: day(r.entryDate),
    exchange: r.exchange,
    description: r.description,
    debit: num(r.debit),
    credit: num(r.credit),
    balance: num(r.balance),
    isOpening: r.isOpening,
  }));
}

export async function getStatementFiles(): Promise<BrokerStatementFile[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const db = getDb();
  const [rows, labels] = await Promise.all([
    db.brokerImportFile.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 1000 }),
    accountLabels(tenantId),
  ]);
  return rows.map((r) => ({
    id: r.id,
    account: (r.brokerAccountId && labels.get(r.brokerAccountId)?.ownerName) || r.clientCode || "Unknown",
    clientCode: r.clientCode,
    kind: r.kind,
    status: r.status,
    fileName: r.fileName,
    periodFrom: day(r.periodFrom),
    periodTo: day(r.periodTo),
    rowCount: r.rowCount,
    message: r.message ?? "",
    importedAt: iso(r.createdAt),
  }));
}

export async function getPnlStatements(): Promise<{
  statements: BrokerPnlStatementRow[];
  realised: BrokerRealisedRow[];
  dividends: BrokerDividendRow[];
}> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return { statements: [], realised: [], dividends: [] };
  const db = getDb();
  const [statements, labels] = await Promise.all([
    db.brokerPnlStatement.findMany({
      where: { tenantId },
      orderBy: [{ financialYear: "desc" }],
      include: { realised: { orderBy: { sellDate: "desc" } }, dividends: { orderBy: { exDate: "desc" } } },
    }),
    accountLabels(tenantId),
  ]);
  const label = (id: string) => labels.get(id)?.ownerName ?? id;
  const pick = (s: Record<string, number>, ...patterns: RegExp[]) => {
    for (const p of patterns) {
      const k = Object.keys(s).find((key) => p.test(key));
      if (k) return s[k];
    }
    return 0;
  };
  return {
    statements: statements
      .map((st) => {
        const s = (st.summary ?? {}) as Record<string, number>;
        const sumCat = (cat: string) => st.realised.filter((r) => r.category === cat).reduce((t, r) => t + num(r.netPnl), 0);
        return {
          id: st.id,
          account: label(st.brokerAccountId),
          financialYear: st.financialYear,
          periodFrom: day(st.periodFrom),
          periodTo: day(st.periodTo),
          stcg: pick(s, /\(STCG\) Excluding Buyback/i) + pick(s, /\(STCG\) for Buyback/i),
          ltcg: pick(s, /\(LTCG\) Excluding Buyback/i) + pick(s, /\(LTCG\) for Buyback/i),
          intraday: pick(s, /Intraday\s+P&L \(Speculative\)/i, /Intraday Net PnL/i),
          futures: pick(s, /Futures P&L/i),
          options: pick(s, /Options P&L/i),
          fnoFromRows: sumCat("FUTURES") + sumCat("OPTIONS"),
          charges: pick(s, /Total Charges and Statutory Levies/i),
          stt: pick(s, /^Total STT$/i),
          dpCharges: pick(s, /Total DP Charges/i),
          dividends: pick(s, /Total Dividend Earned/i),
          taxable: pick(s, /Total Taxable P&L/i, /^Net PnL$/i),
          ledgerClosing: pick(s, /Ledger Closing Balance/i),
          realisedCount: st.realised.length,
          stUnrealised: pick(s, /Short term unrealised/i),
          ltUnrealised: pick(s, /Long term unrealised/i),
        };
      })
      .sort((a, b) => b.financialYear.localeCompare(a.financialYear) || a.account.localeCompare(b.account)),
    realised: statements.flatMap((st) =>
      st.realised.map((r) => ({
        id: r.id,
        account: label(st.brokerAccountId),
        financialYear: st.financialYear,
        category: r.category,
        symbol: r.symbol,
        isin: r.isin ?? "",
        quantity: num(r.quantity),
        buyDate: day(r.buyDate),
        sellDate: day(r.sellDate),
        buyValue: num(r.buyValue),
        sellValue: num(r.sellValue),
        charges: num(r.charges),
        netPnl: num(r.netPnl),
        longTerm: num(r.longTerm),
        shortTerm: num(r.shortTerm),
      })),
    ),
    dividends: statements.flatMap((st) =>
      st.dividends.map((d) => ({
        id: d.id,
        account: label(st.brokerAccountId),
        financialYear: st.financialYear,
        symbol: d.symbol,
        date: day(d.exDate),
        quantity: num(d.quantity),
        rate: num(d.rate),
        amount: num(d.amount),
      })),
    ),
  };
}
