import "server-only";

import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { listBrokerAccounts } from "./brokers";
import { listFamilyMembers } from "./family";
import { listInsurancePolicies } from "./insurance";
import { getMarketData, type HoldingView } from "./market";
import { listVaultDocuments } from "./documents";
import type { BrokerAccount } from "@/types/broker";
import type { FamilyMember } from "@/types/family";
import type { InsurancePolicy } from "@/types/insurance";
import type { VaultDocument } from "@/types/document";

/** One family member with every figure Home and the member page show. */
export interface MemberSummary extends FamilyMember {
  accounts: BrokerAccount[];
  /** Holdings at the last price plus Angel cash (same source as Home). */
  value: number;
  equity: number;
  cash: number;
  dayChange: number;
  insuranceCover: number;
  policyCount: number;
  /** Linked to Angel and synced at least once. */
  live: boolean;
}

function holdingsOf(holdings: HoldingView[], accounts: BrokerAccount[]): HoldingView[] {
  const codes = accounts.map((a) => `· ${a.clientCode}`);
  return holdings.filter((h) => codes.some((c) => h.account.endsWith(c)));
}

function summarise(
  m: FamilyMember,
  accounts: BrokerAccount[],
  holdings: HoldingView[],
  policies: InsurancePolicy[],
): MemberSummary {
  const mine = accounts.filter((a) => a.memberId === m.id);
  const held = holdingsOf(holdings, mine);
  const cash = mine.reduce((t, a) => t + a.cashBalance, 0);
  const equity = held.length ? held.reduce((t, h) => t + h.current, 0) : mine.reduce((t, a) => t + a.equityValue, 0);
  const cover = policies.filter((p) => p.memberId === m.id && (p.status === "active" || p.status === "grace"));
  return {
    ...m,
    accounts: mine,
    equity,
    cash,
    value: mine.length ? equity + cash : m.netWorth,
    dayChange: held.reduce((t, h) => t + h.dayPnl, 0),
    insuranceCover: cover.reduce((t, p) => t + p.sumAssured, 0),
    policyCount: cover.length,
    live: mine.some((a) => Boolean(a.lastSyncedAt)),
  };
}

async function marketHoldings(): Promise<HoldingView[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  // Holdings do not depend on the user; the watchlist part is ignored here.
  return getMarketData(tenantId, "")
    .then((d) => d.holdings)
    .catch(() => []);
}

export async function listMemberSummaries(): Promise<MemberSummary[]> {
  const [members, accounts, holdings, policies] = await Promise.all([
    listFamilyMembers(),
    listBrokerAccounts(),
    marketHoldings(),
    listInsurancePolicies(),
  ]);
  return members.map((m) => summarise(m, accounts, holdings, policies)).sort((a, b) => b.value - a.value);
}

export interface MemberOrderRow {
  id: string;
  at: string;
  symbol: string;
  side: string;
  quantity: number;
  price: number | null;
  status: string;
  reason: string | null;
  account: string;
}

export interface MemberPage {
  member: MemberSummary;
  holdings: HoldingView[];
  policies: InsurancePolicy[];
  documents: VaultDocument[];
  orders: MemberOrderRow[];
}

export async function getMemberPage(id: string): Promise<MemberPage | null> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return null;
  const [members, accounts, holdings, policies, documents] = await Promise.all([
    listFamilyMembers(),
    listBrokerAccounts(),
    marketHoldings(),
    listInsurancePolicies(),
    listVaultDocuments(),
  ]);
  const m = members.find((x) => x.id === id);
  if (!m) return null;
  const member = summarise(m, accounts, holdings, policies);
  const ids = member.accounts.map((a) => a.id);
  const code = new Map(member.accounts.map((a) => [a.id, a.clientCode]));
  const orders = ids.length
    ? await getDb().order.findMany({
        where: { tenantId, brokerAccountId: { in: ids } },
        orderBy: { createdAt: "desc" },
        take: 15,
        select: { id: true, createdAt: true, symbol: true, side: true, quantity: true, limitPrice: true, averagePrice: true, status: true, statusReason: true, brokerAccountId: true },
      })
    : [];
  return {
    member,
    holdings: holdingsOf(holdings, member.accounts).sort((a, b) => b.current - a.current),
    policies: policies.filter((p) => p.memberId === id),
    documents: documents.filter((d) => d.owner === m.name).slice(0, 10),
    orders: orders.map((o) => ({
      id: o.id,
      at: o.createdAt.toISOString(),
      symbol: o.symbol,
      side: o.side,
      quantity: Number(o.quantity),
      price: o.averagePrice ? Number(o.averagePrice) : o.limitPrice ? Number(o.limitPrice) : null,
      status: o.status,
      reason: o.statusReason,
      account: code.get(o.brokerAccountId) ?? "",
    })),
  };
}
