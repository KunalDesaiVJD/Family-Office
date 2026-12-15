import "server-only";

import { getFinancialYear } from "@/lib/portfolio/financialYear";
import { baseSymbol } from "@/lib/portfolio/stockView";
import {
  HARVEST_RULES_FY2026_27,
  planHarvest,
  type HarvestPlan,
  type HarvestPosition,
  type Taxpayer,
} from "@/lib/tax/harvest";
import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { num } from "./mappers";
import { getPortfolioData } from "./portfolio";

export interface HarvestSettings {
  surcharge: number;
  minBenefit: number;
  useExemption: boolean;
}

export interface BuybackBasketView {
  id: string;
  name: string;
  notBefore: string | null;
  ready: boolean;
  createdAt: string;
  legs: { symbol: string; account: string; quantity: number; sold: number; sellStatus: string }[];
}

export interface HarvestData {
  financialYear: string;
  plan: HarvestPlan;
  buybacks: BuybackBasketView[];
  positionMeta: Record<string, { brokerAccountId: string; base: string; quantity: number }>;
}

/** Today in IST as YYYY-MM-DD. */
export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function parseHarvestSettings(sp: Record<string, string | string[] | undefined>): HarvestSettings {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : (sp[k] as string | undefined));
  const sc = Number(one("surcharge"));
  const mb = Number(one("min"));
  return {
    surcharge: [0, 0.1, 0.15].includes(sc) ? sc : 0,
    minBenefit: Number.isFinite(mb) && mb >= 0 ? Math.min(mb, 100_000) : 500,
    useExemption: one("exemption") !== "off",
  };
}

/**
 * Inputs for the harvesting planner, from our FIFO books: realised gains for
 * this tax year per PAN, and every open delivery lot priced at the latest LTP.
 * A position is held back when our books cannot be trusted to give the same
 * FIFO cost Angel's depository will use.
 */
export async function getHarvestData(settings: HarvestSettings, now = new Date()): Promise<HarvestData | null> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return null;
  const db = getDb();
  const today = istToday(now);
  const fy = getFinancialYear(now).key;

  const [{ ledger, brokerHoldings, trades }, accounts, pendingBaskets] = await Promise.all([
    getPortfolioData(),
    db.brokerAccount.findMany({
      where: { tenantId },
      include: { member: { select: { id: true, name: true, panProfile: { select: { id: true, pan: true, holderName: true } } } } },
    }),
    db.basket.findMany({
      where: { tenantId, purpose: "TAX_HARVEST_BUYBACK", status: "DRAFT" },
      orderBy: { createdAt: "desc" },
      include: { legs: { orderBy: { position: "asc" }, include: { brokerAccount: { select: { ownerName: true, clientCode: true, member: { select: { name: true } } } } } } },
    }),
  ]);

  const acct = new Map(
    accounts.map((a) => {
      const member = a.member;
      const taxpayer = member?.panProfile?.id ?? member?.id ?? a.id;
      return [
        a.id,
        {
          taxpayer,
          name: member?.name ?? a.ownerName,
          pan: member?.panProfile?.pan ?? "",
          label: `${member?.name ?? a.ownerName} · ${a.clientCode}`,
          canTrade: Boolean(a.credentialRef?.startsWith("vault:angel/")),
        },
      ];
    }),
  );

  // Taxpayers and their realised result for the year so far.
  const taxpayers = new Map<string, Taxpayer>();
  const ensure = (brokerAccountId: string) => {
    const a = acct.get(brokerAccountId);
    if (!a) return null;
    let t = taxpayers.get(a.taxpayer);
    if (!t) {
      t = { key: a.taxpayer, name: a.name, pan: a.pan, realised: { st: 0, lt: 0 } };
      taxpayers.set(a.taxpayer, t);
    }
    return t;
  };
  for (const l of ledger.closedLots) {
    if (l.financialYear !== fy) continue;
    const t = ensure(l.brokerAccountId);
    if (!t) continue;
    if (l.gainType === "STCG") t.realised.st += l.realisedGainLoss;
    else if (l.gainType === "LTCG") t.realised.lt += l.realisedGainLoss;
  }

  // Angel's quantity and today's trades per account + ISIN.
  const angelQty = new Map<string, number>();
  const accountsWithSnapshot = new Set<string>();
  for (const h of brokerHoldings) {
    accountsWithSnapshot.add(h.brokerAccountId);
    angelQty.set(`${h.brokerAccountId}|${h.isin}`, (angelQty.get(`${h.brokerAccountId}|${h.isin}`) ?? 0) + h.quantity);
  }
  const tradedToday = new Set(trades.filter((t) => istToday(new Date(t.tradeDateTime)) === today).map((t) => `${t.brokerAccountId}|${t.isin}`));
  const pendingBuyback = new Set<string>();
  for (const b of pendingBaskets) for (const l of b.legs) pendingBuyback.add(`${l.brokerAccountId}|${baseSymbol(l.symbol)}`);
  const prices = new Map<string, number>();
  for (const h of ledger.accountHoldings) if (h.latestPrice) prices.set(`${h.brokerAccountId}|${h.isin}`, h.latestPrice);

  const groups = new Map<string, HarvestPosition>();
  const positionMeta: HarvestData["positionMeta"] = {};
  for (const lot of [...ledger.openLots].sort((a, b) => a.buyDate.localeCompare(b.buyDate))) {
    if (lot.productType !== "DELIVERY" || lot.remainingQuantity <= 0) continue;
    const a = acct.get(lot.brokerAccountId);
    const t = ensure(lot.brokerAccountId);
    if (!a || !t) continue;
    const key = `${lot.brokerAccountId}|${lot.isin}`;
    let p = groups.get(key);
    if (!p) {
      p = { key, taxpayer: t.key, brokerAccountId: lot.brokerAccountId, account: a.label, symbol: baseSymbol(lot.tradingSymbol), isin: lot.isin, price: prices.get(key) ?? 0, lots: [] };
      groups.set(key, p);
    }
    p.lots.push({ buyDate: lot.buyDate.slice(0, 10), quantity: lot.remainingQuantity, costPerShare: lot.buyPrice + lot.buyCharges / lot.originalQuantity });
  }
  for (const p of groups.values()) {
    const books = p.lots.reduce((s, l) => s + l.quantity, 0);
    const angel = angelQty.get(p.key);
    const a = acct.get(p.brokerAccountId)!;
    positionMeta[p.key] = { brokerAccountId: p.brokerAccountId, base: p.symbol, quantity: books };
    if (!a.canTrade) p.blocked = "This account is not set up for trading from the office PC.";
    else if (!(p.price > 0)) p.blocked = "No current price yet. It appears after the next holdings sync.";
    else if (!accountsWithSnapshot.has(p.brokerAccountId)) p.blocked = "Angel's holdings for this account have not synced yet, so our books cannot be checked.";
    else if (angel === undefined || Math.abs(angel - books) > 1e-6)
      p.blocked = `Our books show ${books} shares, Angel shows ${angel ?? 0}. Add the missing purchases under Opening positions so the FIFO cost matches Angel's.`;
    else if (tradedToday.has(p.key)) p.blocked = "Traded in this account today. A sale now would be squared off against it as intraday.";
    else if (pendingBuyback.has(`${p.brokerAccountId}|${p.symbol}`)) p.blocked = "Sold for harvesting already; waiting for the buy-back.";
  }

  const plan = planHarvest([...taxpayers.values()].sort((x, y) => x.name.localeCompare(y.name)), [...groups.values()], today, {
    rules: { ...HARVEST_RULES_FY2026_27, surcharge: settings.surcharge },
    minBenefit: settings.minBenefit,
    useExemption: settings.useExemption,
  });

  const buybacks: BuybackBasketView[] = await Promise.all(
    pendingBaskets.map(async (b) => {
      const sell = b.linkedBasketId
        ? await db.basket.findFirst({ where: { id: b.linkedBasketId, tenantId }, include: { legs: { orderBy: { position: "asc" }, include: { order: true } } } })
        : null;
      return {
        id: b.id,
        name: b.name,
        notBefore: b.notBefore?.toISOString() ?? null,
        ready: !b.notBefore || b.notBefore <= now,
        createdAt: b.createdAt.toISOString(),
        legs: b.legs.map((l, i) => {
          const s = sell?.legs[i];
          return {
            symbol: l.symbol,
            account: `${l.brokerAccount.member?.name ?? l.brokerAccount.ownerName} · ${l.brokerAccount.clientCode}`,
            quantity: num(l.quantity),
            sold: s?.order ? num(s.order.filledQuantity) : 0,
            sellStatus: s?.order?.status ?? "NOT_SENT",
          };
        }),
      };
    }),
  );

  return { financialYear: fy, plan, buybacks, positionMeta };
}
