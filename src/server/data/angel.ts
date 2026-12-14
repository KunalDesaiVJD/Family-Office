import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, lower, num } from "./mappers";
import { getBrokerLedger, getBrokerTrades } from "./brokerStatements";
import type {
  AngelAccount,
  AngelFunds,
  AngelHolding,
  AngelLedgerEntry,
  AngelOrder,
  AngelPosition,
  AngelSyncRun,
  AngelTrade,
  SyncLogEntry,
} from "@/types/angel";

const ANGEL = "Angel One";

export interface BrokerHubData {
  accounts: AngelAccount[];
  holdings: AngelHolding[];
  orders: AngelOrder[];
  trades: AngelTrade[];
  positions: AngelPosition[];
  ledger: AngelLedgerEntry[];
  syncRun: AngelSyncRun;
  accountSyncLogs: SyncLogEntry[];
  funds: AngelFunds;
  lastSyncedAt: string;
}

const EMPTY: BrokerHubData = {
  accounts: [],
  holdings: [],
  orders: [],
  trades: [],
  positions: [],
  ledger: [],
  syncRun: { startedAt: "", finishedAt: "", total: 0, succeeded: 0, failed: 0, status: "success" },
  accountSyncLogs: [],
  funds: { availableCash: 0, net: 0, utilised: 0, collateral: 0, payin: 0 },
  lastSyncedAt: "",
};

/**
 * Broker Hub data for every Angel account of the tenant. Balances and holdings
 * are written by the office-server sync (the only machine that calls Angel);
 * this reads what it last stored. Trades and the ledger also come from Angel's
 * statements, which the office PC imports from its report folders.
 */
export function getBrokerHubData(): Promise<BrokerHubData> {
  return withTenant(EMPTY, async (tenantId) => {
    const db = getDb();
    const accounts = await db.brokerAccount.findMany({
      where: { tenantId, broker: ANGEL },
      orderBy: { ownerName: "asc" },
      include: { member: { select: { name: true, relationship: true } } },
    });
    const ids = accounts.map((a) => a.id);
    const label = new Map(accounts.map((a) => [a.id, a.ownerName]));

    // Latest snapshot per account: rows sharing the account's newest asOf.
    const latest = await db.holdingSnapshot.groupBy({
      by: ["brokerAccountId"],
      where: { tenantId, brokerAccountId: { in: ids } },
      _max: { asOf: true },
    });
    const snapshots = latest.length
      ? await db.holdingSnapshot.findMany({
          where: {
            tenantId,
            OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf ?? undefined })),
          },
          include: { instrument: true },
          orderBy: { value: "desc" },
        })
      : [];

    const [orders, trades, positions, brokerTrades, ledger] = await Promise.all([
      db.order.findMany({ where: { tenantId, brokerAccountId: { in: ids } }, orderBy: { createdAt: "desc" }, take: 200 }),
      db.trade.findMany({ where: { tenantId, brokerAccountId: { in: ids } }, orderBy: { tradedAt: "desc" }, take: 200 }),
      latestPositions(tenantId, ids),
      getBrokerTrades(),
      getBrokerLedger(),
    ]);
    // Fills of portal orders also arrive from SmartAPI and the contract note;
    // show each fill once.
    const knownFills = new Set(brokerTrades.map((t) => `${t.brokerAccountId}|${t.tradeNo}`));
    const sourceLabel = { CONTRACT_NOTE: "Contract note", TRADE_SUMMARY: "Trade report", SMARTAPI: "SmartAPI" } as const;

    const holdings: AngelHolding[] = snapshots.map((h) => ({
      account: label.get(h.brokerAccountId) ?? h.brokerAccountId,
      symbol: h.instrument.symbol,
      name: h.instrument.name,
      quantity: num(h.quantity),
      avgPrice: num(h.avgPrice),
      ltp: num(h.ltp),
      value: num(h.value),
      dayChangePct: h.dayChangePct,
      sector: h.instrument.sector ?? "",
    }));

    const angelAccounts: AngelAccount[] = accounts.map((a) => {
      const own = snapshots.filter((h) => h.brokerAccountId === a.id);
      const value = own.reduce((s, h) => s + num(h.value), 0);
      const weighted = own.reduce((s, h) => s + num(h.value) * h.dayChangePct, 0);
      const status = lower<string>(a.connectionStatus);
      return {
        id: a.id,
        tenantId: a.tenantId,
        memberId: a.memberId ?? "",
        memberName: a.member?.name ?? a.ownerName,
        relationship: a.member ? lower<string>(a.member.relationship) : "",
        clientCode: a.clientCode,
        broker: a.broker,
        authStatus: a.pendingAuth || status === "auth_required" ? "auth_required" : a.lastSyncedAt ? "authenticated" : "not_linked",
        syncStatus: status === "error" ? "error" : status === "syncing" ? "syncing" : a.lastSyncedAt ? "synced" : "never",
        lastSyncedAt: a.lastSyncedAt ? iso(a.lastSyncedAt) : null,
        summary: {
          holdingsCount: own.length,
          holdingsValue: value,
          dayChangePct: value ? weighted / value : 0,
          availableCash: num(a.cashBalance),
          net: num(a.netMargin) || num(a.cashBalance),
          utilised: 0,
        },
      };
    });

    const synced = angelAccounts.filter((a) => a.lastSyncedAt);
    const failed = angelAccounts.filter((a) => a.syncStatus === "error").length;
    const lastSyncedAt = synced.map((a) => a.lastSyncedAt as string).sort().at(-1) ?? "";
    const cash = angelAccounts.reduce((s, a) => s + a.summary.availableCash, 0);

    return {
      accounts: angelAccounts,
      holdings,
      orders: orders.map((o) => ({
        id: o.id,
        account: label.get(o.brokerAccountId) ?? o.brokerAccountId,
        symbol: o.symbol,
        side: o.side,
        orderType: o.orderType,
        quantity: num(o.quantity),
        price: num(o.limitPrice),
        status: o.status,
        time: iso(o.placedAt ?? o.createdAt),
      })),
      trades: [
        ...trades
          .filter((t) => !knownFills.has(`${t.brokerAccountId}|${t.externalId ?? ""}`))
          .map((t) => ({
            id: t.id,
            account: label.get(t.brokerAccountId) ?? t.brokerAccountId,
            symbol: t.symbol,
            side: t.side,
            quantity: num(t.quantity),
            price: num(t.price),
            value: num(t.value),
            time: iso(t.tradedAt),
            charges: num(t.charges),
            source: "Portal",
          })),
        ...brokerTrades.map((t) => ({
          id: t.id,
          account: t.account,
          symbol: t.symbol,
          side: t.side,
          quantity: t.quantity,
          price: t.price,
          value: t.value,
          time: `${t.tradeDate}T${t.tradeTime || "00:00:00"}+05:30`,
          hasTime: Boolean(t.tradeTime),
          product: t.product,
          charges: Math.round((t.brokerage + t.otherCharges) * 100) / 100,
          source: sourceLabel[t.source],
        })),
      ]
        .sort((a, b) => b.time.localeCompare(a.time))
        .filter(perAccountCap(BROKER_HUB_ROWS_PER_ACCOUNT)),
      positions: positions.map((p) => ({
        account: label.get(p.brokerAccountId) ?? p.brokerAccountId,
        symbol: p.symbol,
        product: p.productType,
        netQty: num(p.netQty),
        avgPrice: num(p.avgPrice),
        ltp: num(p.ltp),
        pnl: num(p.pnl),
      })),
      ledger: ledger.filter(perAccountCap(BROKER_HUB_ROWS_PER_ACCOUNT)).map((e) => ({
        account: e.account,
        date: e.date,
        particulars: e.description,
        voucher: [e.book === "Combined" ? "" : e.book, e.exchange.toUpperCase()].filter(Boolean).join(" · ") || (e.isOpening ? "Opening" : "—"),
        debit: e.debit,
        credit: e.credit,
        balance: e.balance,
      })),
      syncRun: {
        startedAt: lastSyncedAt,
        finishedAt: lastSyncedAt,
        total: angelAccounts.length,
        succeeded: synced.length - failed,
        failed,
        status: failed === 0 ? "success" : failed < angelAccounts.length ? "partial" : "failed",
      },
      accountSyncLogs: [],
      funds: { availableCash: cash, net: cash, utilised: 0, collateral: 0, payin: 0 },
      lastSyncedAt,
    };
  });
}

/**
 * Broker Hub shows the latest rows per account; the full history lives in
 * the Tax Centre and the imported statements. Keeps the page small (it sent
 * 767 KB on 14 Dec 2026) and stops it slowing down as history grows.
 */
export const BROKER_HUB_ROWS_PER_ACCOUNT = 300;

function perAccountCap(max: number) {
  const seen = new Map<string, number>();
  return (row: { account: string }) => {
    const n = (seen.get(row.account) ?? 0) + 1;
    seen.set(row.account, n);
    return n <= max;
  };
}

/** Only each account's newest position snapshot, not every 5-minute sync ever saved. */
async function latestPositions(tenantId: string, ids: string[]) {
  const db = getDb();
  const latest = await db.positionSnapshot.groupBy({
    by: ["brokerAccountId"],
    where: { tenantId, brokerAccountId: { in: ids } },
    _max: { asOf: true },
  });
  if (latest.length === 0) return [];
  return db.positionSnapshot.findMany({
    where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf ?? undefined })) },
    orderBy: { symbol: "asc" },
  });
}
