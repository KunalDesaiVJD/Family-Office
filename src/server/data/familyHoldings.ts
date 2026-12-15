import "server-only";

import { matchLots, type BuyLot } from "@/lib/portfolio/holdingLots";
import { baseSymbol } from "@/lib/portfolio/stockView";
import type { MemberStatus } from "@/types/family";

import { getCurrentTenantId } from "../tenant";
import { listBrokerAccounts } from "./brokers";
import { listFamilyMembers } from "./family";
import { getMarketData } from "./market";
import { getOpeningData } from "./openingPositions";
import { getPortfolioData } from "./portfolio";

/** One stock in one Angel account, with the buy lots behind Angel's quantity. */
export interface AccountHolding {
  key: string;
  accountId: string;
  memberId: string;
  symbol: string;
  base: string;
  isin: string | null;
  exchange: string;
  token: string;
  tickSize: number;
  quantity: number;
  avgPrice: number;
  ltp: number;
  invested: number;
  current: number;
  dayPnl: number;
  lots: BuyLot[];
  unknownQuantity: number;
}

export interface ExplorerAccount {
  id: string;
  clientCode: string;
  cash: number;
  live: boolean;
  /** Statement date when the account is valued from Angel's statement. */
  statementAsOf?: string;
}

export interface ExplorerMember {
  id: string;
  name: string;
  relationship: string;
  pan: string | null;
  status: MemberStatus;
  accounts: ExplorerAccount[];
}

export interface FamilyExplorerData {
  members: ExplorerMember[];
  holdings: AccountHolding[];
  /** Today in India (YYYY-MM-DD), the default sale date. */
  today: string;
}

const indiaToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export async function getFamilyExplorer(): Promise<FamilyExplorerData> {
  const tenantId = await getCurrentTenantId();
  const empty: FamilyExplorerData = { members: [], holdings: [], today: indiaToday() };
  if (!tenantId) return empty;
  const [members, accounts, market, portfolio, opening] = await Promise.all([
    listFamilyMembers(),
    listBrokerAccounts(),
    getMarketData(tenantId, "").catch(() => null),
    getPortfolioData().catch(() => null),
    getOpeningData().catch(() => null),
  ]);

  const memberOf = new Map(accounts.map((a) => [a.id, a.memberId]));
  const keyOf = (accountId: string, isin: string | null | undefined, symbol: string) => `${accountId}|${isin || baseSymbol(symbol)}`;

  // Delivery lots from our books, by account and stock.
  const tradeLots = new Map<string, BuyLot[]>();
  for (const l of portfolio?.ledger.openLots ?? []) {
    if (l.productType !== "DELIVERY" || l.remainingQuantity <= 0) continue;
    const lot: BuyLot = { buyDate: l.buyDate.slice(0, 10), quantity: l.remainingQuantity, price: l.buyPrice, source: "trade" };
    for (const k of new Set([keyOf(l.brokerAccountId, l.isin, l.tradingSymbol), keyOf(l.brokerAccountId, null, l.tradingSymbol)])) {
      tradeLots.set(k, [...(tradeLots.get(k) ?? []), lot]);
    }
  }
  // Approved opening positions with a real acquisition date.
  const openingLots = new Map<string, BuyLot[]>();
  for (const r of opening?.rows ?? []) {
    if (r.status === "draft" || r.dateToConfirm) continue;
    const lot: BuyLot = { buyDate: r.acquiredOn, quantity: r.quantity, price: r.costPerUnit, source: "opening" };
    for (const k of new Set([keyOf(r.brokerAccountId, r.isin, r.symbol), keyOf(r.brokerAccountId, null, r.symbol)])) {
      openingLots.set(k, [...(openingLots.get(k) ?? []), lot]);
    }
  }
  const lotsFor = (map: Map<string, BuyLot[]>, accountId: string, isin: string | null, symbol: string) =>
    (isin ? map.get(keyOf(accountId, isin, symbol)) : undefined) ?? map.get(keyOf(accountId, null, symbol)) ?? [];

  const holdings: AccountHolding[] = (market?.holdings ?? [])
    .filter((h) => h.quantity > 0)
    .map((h) => {
      const matched = matchLots(
        h.quantity,
        lotsFor(tradeLots, h.brokerAccountId, h.isin, h.symbol),
        lotsFor(openingLots, h.brokerAccountId, h.isin, h.symbol),
      );
      return {
        key: h.key,
        accountId: h.brokerAccountId,
        memberId: memberOf.get(h.brokerAccountId) ?? "",
        symbol: h.symbol,
        base: baseSymbol(h.symbol),
        isin: h.isin,
        exchange: h.exchange,
        token: h.token,
        tickSize: h.instrument?.tickSize || 0.05,
        quantity: h.quantity,
        avgPrice: h.avgPrice,
        ltp: h.ltp,
        invested: h.invested,
        current: h.current,
        dayPnl: h.dayPnl,
        ...matched,
      };
    });

  return {
    today: indiaToday(),
    holdings,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      relationship: m.relationship,
      pan: m.pan || null,
      status: m.status,
      accounts: accounts
        .filter((a) => a.memberId === m.id)
        .map((a) => ({
          id: a.id,
          clientCode: a.clientCode,
          cash: a.cashBalance,
          live: Boolean(a.lastSyncedAt) && a.valuationSource !== "statement",
          statementAsOf: a.valuationSource === "statement" ? a.valuationAsOf : undefined,
        })),
    })),
  };
}
