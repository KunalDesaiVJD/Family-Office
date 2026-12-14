import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, num } from "./mappers";
import type { ChainContract } from "@/lib/trading/optionChain";
import { upcomingExpiries } from "@/lib/trading/optionChain";

export interface ToolAccount {
  id: string;
  label: string;
}

/** Angel accounts the office PC can trade (keys in its vault). */
export function listToolAccounts(): Promise<ToolAccount[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().brokerAccount.findMany({
      where: { tenantId, credentialRef: { startsWith: "vault:angel/" } },
      orderBy: { ownerName: "asc" },
      include: { member: { select: { name: true } } },
    });
    return rows.map((a) => ({ id: a.id, label: `${a.member?.name ?? a.ownerName} · ${a.clientCode}` }));
  });
}

export interface Underlying {
  name: string;
  exchange: string;
  kind: "index" | "stock";
}

const OPTION_TYPES = ["OPTIDX", "OPTSTK"];

/** Every name with listed options (NFO and BFO), indices first. */
export async function listUnderlyings(): Promise<Underlying[]> {
  const rows = await getDb().brokerInstrument.findMany({
    where: { exchange: { in: ["NFO", "BFO"] }, instrumentType: { in: OPTION_TYPES } },
    distinct: ["name", "exchange", "instrumentType"],
    select: { name: true, exchange: true, instrumentType: true },
  });
  const seen = new Set<string>();
  return rows
    .map((r) => ({ name: r.name, exchange: r.exchange, kind: r.instrumentType === "OPTIDX" ? ("index" as const) : ("stock" as const) }))
    .filter((u) => (seen.has(`${u.exchange}|${u.name}`) ? false : (seen.add(`${u.exchange}|${u.name}`), true)))
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "index" ? -1 : 1));
}

export async function listExpiries(name: string, exchange: string): Promise<string[]> {
  const rows = await getDb().brokerInstrument.findMany({
    where: { name, exchange, instrumentType: { in: OPTION_TYPES } },
    distinct: ["expiry"],
    select: { expiry: true },
  });
  return upcomingExpiries(rows.map((r) => r.expiry ?? "").filter(Boolean));
}

export async function listContracts(name: string, exchange: string, expiry: string): Promise<ChainContract[]> {
  const rows = await getDb().brokerInstrument.findMany({
    where: { name, exchange, expiry, instrumentType: { in: OPTION_TYPES } },
  });
  return rows
    .map((r) => ({
      exchange: r.exchange,
      token: r.token,
      symbol: r.symbol,
      strike: num(r.strike),
      type: (r.symbol.endsWith("CE") ? "CE" : r.symbol.endsWith("PE") ? "PE" : "") as "CE" | "PE",
      lotSize: r.lotSize,
      tickSize: num(r.tickSize),
    }))
    .filter((c) => c.strike > 0 && (c.type === "CE" || c.type === "PE"));
}

/** The cash-market row whose price is the option's spot: the index, or the stock's -EQ line. */
export async function findUnderlyingQuoteToken(name: string, optionExchange: string): Promise<{ exchange: string; token: string } | null> {
  const cash = optionExchange === "BFO" ? "BSE" : "NSE";
  const row = await getDb().brokerInstrument.findFirst({
    where: {
      exchange: cash,
      name,
      OR: [{ instrumentType: "AMXIDX" }, { symbol: `${name}-EQ` }, { symbol: name }],
    },
    orderBy: { instrumentType: "desc" },
  });
  return row ? { exchange: row.exchange, token: row.token } : null;
}

// --- GTT --------------------------------------------------------------------

export interface GttRow {
  id: string;
  account: string;
  brokerAccountId: string;
  symbol: string;
  exchange: string;
  side: "BUY" | "SELL";
  quantity: number;
  triggerPrice: number;
  limitPrice: number;
  leg: string;
  ocoGroupId: string | null;
  status: string;
  reason: string;
  createdById: string;
  createdByName: string;
  approverIds: string[];
  checkersRequired: number;
  createdAt: string;
}

export function listGttRules(): Promise<GttRow[]> {
  return withTenant([], async (tenantId) => {
    const db = getDb();
    const [rules, accounts, users] = await Promise.all([
      db.gttRule.findMany({
        where: {
          tenantId,
          OR: [
            { status: { in: ["PENDING_APPROVAL", "QUEUED", "ACTIVE", "CANCEL_REQUESTED"] } },
            { updatedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      listToolAccounts(),
      db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    ]);
    const label = new Map(accounts.map((a) => [a.id, a.label]));
    const userName = new Map(users.map((u) => [u.id, u.name]));
    return rules.map((r) => ({
      id: r.id,
      account: label.get(r.brokerAccountId) ?? r.brokerAccountId,
      brokerAccountId: r.brokerAccountId,
      symbol: r.symbol,
      exchange: r.exchange,
      side: r.side,
      quantity: num(r.quantity),
      triggerPrice: num(r.triggerPrice),
      limitPrice: num(r.limitPrice),
      leg: r.leg,
      ocoGroupId: r.ocoGroupId,
      status: r.status,
      reason: r.statusReason ?? r.brokerStatusText ?? "",
      createdById: r.createdById,
      createdByName: userName.get(r.createdById) ?? "",
      approverIds: r.approverIds,
      checkersRequired: r.checkersRequired,
      createdAt: iso(r.createdAt),
    }));
  });
}

// --- Baskets ----------------------------------------------------------------

export interface BasketLegRow {
  id: string;
  brokerAccountId: string;
  account: string;
  exchange: string;
  token: string;
  symbol: string;
  side: "BUY" | "SELL";
  productType: string;
  quantity: number;
  limitPrice: number;
  value: number;
  orderId: string | null;
  orderStatus: string | null;
  orderReason: string | null;
}

export interface BasketRow {
  id: string;
  name: string;
  status: "DRAFT" | "SUBMITTED";
  createdByName: string;
  submittedAt: string | null;
  createdAt: string;
  legs: BasketLegRow[];
  value: number;
}

export function listBaskets(): Promise<BasketRow[]> {
  return withTenant([], async (tenantId) => {
    const db = getDb();
    const [baskets, accounts, users] = await Promise.all([
      db.basket.findMany({
        where: { tenantId },
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: { legs: { orderBy: { position: "asc" }, include: { order: { select: { status: true, statusReason: true } } } } },
      }),
      listToolAccounts(),
      db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    ]);
    const label = new Map(accounts.map((a) => [a.id, a.label]));
    const userName = new Map(users.map((u) => [u.id, u.name]));
    return baskets.map((b) => {
      const legs = b.legs.map((l) => ({
        id: l.id,
        brokerAccountId: l.brokerAccountId,
        account: label.get(l.brokerAccountId) ?? l.brokerAccountId,
        exchange: l.exchange,
        token: l.symbolToken,
        symbol: l.symbol,
        side: l.side,
        productType: l.productType,
        quantity: num(l.quantity),
        limitPrice: num(l.limitPrice),
        value: num(l.quantity) * num(l.limitPrice),
        orderId: l.orderId,
        orderStatus: l.order?.status ?? null,
        orderReason: l.order?.statusReason ?? null,
      }));
      return {
        id: b.id,
        name: b.name,
        status: b.status,
        createdByName: userName.get(b.createdById) ?? "",
        submittedAt: b.submittedAt ? iso(b.submittedAt) : null,
        createdAt: iso(b.createdAt),
        legs,
        value: legs.reduce((s, l) => s + l.value, 0),
      };
    });
  });
}

// --- Kill switch -------------------------------------------------------------

export interface HaltRow {
  id: string;
  scope: string;
  brokerAccountId: string | null;
  reason: string;
  haltedBy: string;
  liftedBy: string;
  createdAt: string;
  liftedAt: string | null;
}

export function listHalts(): Promise<HaltRow[]> {
  return withTenant([], async (tenantId) => {
    const db = getDb();
    const [halts, accounts, users] = await Promise.all([
      db.tradingHalt.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 100 }),
      listToolAccounts(),
      db.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    ]);
    const label = new Map(accounts.map((a) => [a.id, a.label]));
    const userName = new Map(users.map((u) => [u.id, u.name]));
    return halts.map((h) => ({
      id: h.id,
      scope: h.brokerAccountId ? label.get(h.brokerAccountId) ?? h.brokerAccountId : "Whole family",
      brokerAccountId: h.brokerAccountId,
      reason: h.reason,
      haltedBy: userName.get(h.haltedById) ?? "",
      liftedBy: h.liftedById ? userName.get(h.liftedById) ?? "" : "",
      createdAt: iso(h.createdAt),
      liftedAt: h.liftedAt ? iso(h.liftedAt) : null,
    }));
  });
}
