import "server-only";

import { getFinancialYear } from "@/lib/portfolio/financialYear";
import { baseSymbol } from "@/lib/portfolio/stockView";
import type { NormalizedTrade } from "@/lib/portfolio/types";
import {
  HARVEST_RULES_FY2026_27,
  lotIsLongTerm,
  planHarvest,
  type HarvestLot,
  type HarvestPlan,
  type HarvestPosition,
  type Taxpayer,
  type TaxpayerAdjustments,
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

export interface AccountSource {
  account: string;
  source: string;
  connected: boolean;
}

export interface HarvestData {
  financialYear: string;
  plan: HarvestPlan;
  buybacks: BuybackBasketView[];
  positionMeta: Record<string, { brokerAccountId: string; base: string; quantity: number; canOrder: boolean }>;
  sources: AccountSource[];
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

const pick = (s: Record<string, number>, ...patterns: RegExp[]) => {
  let total = 0;
  for (const p of patterns) {
    const k = Object.keys(s).find((key) => p.test(key));
    if (k) total += s[k];
  }
  return total;
};

interface Replay {
  lots: HarvestLot[];
  st: number;
  lt: number;
  oversold: number;
}

/** Apply later trades to a FIFO queue of lots, booking the gain or loss of every sale. */
function replay(start: HarvestLot[], trades: NormalizedTrade[]): Replay {
  const lots = start.map((l) => ({ ...l }));
  let st = 0;
  let lt = 0;
  let oversold = 0;
  for (const t of trades) {
    const day = istToday(new Date(t.tradeDateTime));
    if (t.transactionType === "BUY") {
      lots.push({ buyDate: day, quantity: t.quantity, costPerShare: t.price + t.totalCharges / t.quantity, source: "books" });
      continue;
    }
    let left = t.quantity;
    const sellPerShare = t.price - t.totalCharges / t.quantity;
    while (left > 0 && lots.length) {
      const lot = lots[0];
      const take = Math.min(left, lot.quantity);
      const g = take * (sellPerShare - lot.costPerShare);
      if (lotIsLongTerm(lot, day)) lt += g;
      else st += g;
      lot.quantity -= take;
      left -= take;
      if (lot.quantity <= 1e-9) lots.shift();
    }
    oversold += left;
  }
  return { lots, st, lt, oversold };
}

/**
 * Inputs for the harvesting planner. For each account the starting point is
 * Angel's latest tax P&L statement for the year (realised STCG/LTCG and open
 * holdings split long/short term by Angel's depository FIFO since 2010), then
 * every trade after the statement date is replayed from our books. Accounts
 * without a statement use our FIFO books alone. Quantities are then checked
 * against Angel's live holdings where the account is connected.
 */
export async function getHarvestData(settings: HarvestSettings, now = new Date()): Promise<HarvestData | null> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return null;
  const db = getDb();
  const today = istToday(now);
  const fy = getFinancialYear(now);
  const fyShort = fy.key.replace(/^FY\s*/, "");

  const [{ ledger, trades }, accounts, statements, profiles, pendingBaskets, snapshots] = await Promise.all([
    getPortfolioData(),
    db.brokerAccount.findMany({
      where: { tenantId },
      include: { member: { select: { id: true, name: true, panProfile: { select: { id: true, pan: true } } } } },
    }),
    db.brokerPnlStatement.findMany({ where: { tenantId, financialYear: fyShort }, include: { openHoldings: true } }),
    db.harvestProfile.findMany({ where: { tenantId } }),
    db.basket.findMany({
      where: { tenantId, purpose: "TAX_HARVEST_BUYBACK", status: "DRAFT" },
      orderBy: { createdAt: "desc" },
      include: { legs: { orderBy: { position: "asc" }, include: { brokerAccount: { select: { ownerName: true, clientCode: true, member: { select: { name: true } } } } } } },
    }),
    latestSnapshots(tenantId),
  ]);

  const profileOf = new Map(profiles.map((p) => [p.taxpayerKey, p]));
  const acct = new Map(
    accounts.map((a) => [
      a.id,
      {
        taxpayer: a.member?.panProfile?.id ?? a.member?.id ?? a.id,
        name: a.member?.name ?? a.ownerName,
        pan: a.member?.panProfile?.pan ?? "",
        label: `${a.member?.name ?? a.ownerName} · ${a.clientCode}`,
        canTrade: Boolean(a.credentialRef?.startsWith("vault:angel/")),
        connected: a.connectionStatus === "CONNECTED" || Boolean(a.lastSyncedAt && now.getTime() - a.lastSyncedAt.getTime() < 86_400_000),
      },
    ]),
  );

  const taxpayers = new Map<string, Taxpayer>();
  const ensure = (brokerAccountId: string) => {
    const a = acct.get(brokerAccountId);
    if (!a) return null;
    let t = taxpayers.get(a.taxpayer);
    if (!t) {
      const p = profileOf.get(a.taxpayer);
      const adjust: TaxpayerAdjustments | undefined = p
        ? { bfStLoss: num(p.bfStLoss), bfLtLoss: num(p.bfLtLoss), otherSt: num(p.otherSt), otherLt: num(p.otherLt), surcharge: p.surcharge }
        : undefined;
      t = { key: a.taxpayer, name: a.name, pan: a.pan, realised: { st: 0, lt: 0 }, adjust };
      taxpayers.set(a.taxpayer, t);
    }
    return t;
  };
  const notes = new Map<string, string[]>();
  const note = (taxpayer: string, text: string) => notes.set(taxpayer, [...(notes.get(taxpayer) ?? []), text]);

  // Latest prices: Angel's live holdings, then live quotes, then the statement's closing rate.
  const priceByIsin = new Map<string, number>();
  for (const s of snapshots) if (s.isin && s.ltp > 0) priceByIsin.set(s.isin, s.ltp);
  const liveByBase = await liveQuotesByBase(db, [...new Set([...ledger.openLots.map((l) => baseSymbol(l.tradingSymbol)), ...statements.flatMap((s) => s.openHoldings.map((h) => baseSymbol(h.symbol)))])]);

  const deliveryTrades = trades.filter((t) => t.productType === "DELIVERY").sort((a, b) => a.tradeDateTime.localeCompare(b.tradeDateTime));
  const tradesOf = (accountId: string, isin: string, after?: string) =>
    deliveryTrades.filter((t) => t.brokerAccountId === accountId && t.isin === isin && (!after || istToday(new Date(t.tradeDateTime)) > after));

  const positions: HarvestPosition[] = [];
  const positionMeta: HarvestData["positionMeta"] = {};
  const sources: AccountSource[] = [];
  const statementOf = new Map(statements.map((s) => [s.brokerAccountId, s]));
  const snapQty = new Map<string, { qty: number; avg: number }>();
  const snapAccounts = new Set<string>();
  for (const s of snapshots) {
    snapAccounts.add(s.brokerAccountId);
    if (!s.isin) continue;
    const k = `${s.brokerAccountId}|${s.isin}`;
    const cur = snapQty.get(k) ?? { qty: 0, avg: 0 };
    snapQty.set(k, { qty: cur.qty + s.quantity, avg: s.avgPrice || cur.avg });
  }

  for (const a of accounts) {
    const info = acct.get(a.id)!;
    const t = ensure(a.id);
    if (!t) continue;
    const stmt = statementOf.get(a.id);
    const asOf = stmt ? (stmt.openHoldings[0]?.asOf ?? stmt.periodTo).toISOString().slice(0, 10) : null;
    const byIsin = new Map<string, { symbol: string; lots: HarvestLot[]; closing: number }>();
    const isins = new Set<string>();

    if (stmt && stmt.openHoldings.length > 0) {
      const s = (stmt.summary ?? {}) as Record<string, number>;
      t.realised.st += pick(s, /\(STCG\) Excluding Buyback/i, /\(STCG\) for Buyback/i);
      t.realised.lt += pick(s, /\(LTCG\) Excluding Buyback/i, /\(LTCG\) for Buyback/i);
      for (const h of stmt.openHoldings) {
        const isin = h.isin ?? `SYM:${baseSymbol(h.symbol)}`;
        const closing = num(h.closingRate);
        const ltQty = num(h.ltQty);
        const stQty = num(h.stQty);
        const lots: HarvestLot[] = [];
        if (ltQty > 0) lots.push({ buyDate: null, term: "LT", quantity: ltQty, costPerShare: closing > 0 ? closing - num(h.ltUnrealised) / ltQty : num(h.avgBuyPrice), source: "angel" });
        if (stQty > 0) {
          const stCost = closing > 0 ? stQty * closing - num(h.stUnrealised) : stQty * num(h.avgBuyPrice);
          // Date the short-term shares from our books where we can (newest first), the rest stay undated.
          const dated: HarvestLot[] = [];
          let need = stQty;
          let datedCost = 0;
          const bookLots = ledger.openLots
            .filter((l) => l.brokerAccountId === a.id && l.isin === h.isin && l.productType === "DELIVERY" && l.buyDate.slice(0, 10) <= (asOf as string))
            .sort((x, y) => y.buyDate.localeCompare(x.buyDate));
          for (const l of bookLots) {
            if (need <= 0) break;
            const take = Math.min(need, l.remainingQuantity);
            const cps = l.buyPrice + l.buyCharges / l.originalQuantity;
            dated.unshift({ buyDate: l.buyDate.slice(0, 10), quantity: take, costPerShare: cps, source: "books" });
            datedCost += take * cps;
            need -= take;
          }
          if (need > 0) {
            const rest = stCost - datedCost;
            lots.push({ buyDate: null, term: "ST", quantity: need, costPerShare: rest > 0 ? rest / need : stCost / stQty, source: "angel" });
          }
          lots.push(...dated);
        }
        byIsin.set(isin, { symbol: baseSymbol(h.symbol), lots, closing });
        isins.add(isin);
      }
      // Trades after the statement date, replayed in FIFO order.
      for (const tr of deliveryTrades) if (tr.brokerAccountId === a.id && istToday(new Date(tr.tradeDateTime)) > (asOf as string)) isins.add(tr.isin);
      for (const isin of isins) {
        const cur = byIsin.get(isin) ?? { symbol: "", lots: [], closing: 0 };
        const later = tradesOf(a.id, isin, asOf as string);
        if (!cur.symbol && later[0]) cur.symbol = baseSymbol(later[0].tradingSymbol);
        const r = replay(cur.lots, later);
        t.realised.st += r.st;
        t.realised.lt += r.lt;
        if (r.oversold > 0) note(t.key, `${cur.symbol}: ${r.oversold} shares sold after ${asOf} are not in Angel's statement.`);
        byIsin.set(isin, { ...cur, lots: r.lots });
      }
      sources.push({ account: info.label, source: `Angel tax P&L to ${asOf}, then our books`, connected: info.connected });
      t.realisedNote = "Angel's tax P&L statement plus later trades";
    } else {
      for (const l of ledger.closedLots) {
        if (l.brokerAccountId !== a.id || l.financialYear !== fy.key) continue;
        if (l.gainType === "STCG") t.realised.st += l.realisedGainLoss;
        else if (l.gainType === "LTCG") t.realised.lt += l.realisedGainLoss;
      }
      for (const l of [...ledger.openLots].sort((x, y) => x.buyDate.localeCompare(y.buyDate))) {
        if (l.brokerAccountId !== a.id || l.productType !== "DELIVERY" || l.remainingQuantity <= 0) continue;
        const cur = byIsin.get(l.isin) ?? { symbol: baseSymbol(l.tradingSymbol), lots: [], closing: 0 };
        cur.lots.push({ buyDate: l.buyDate.slice(0, 10), quantity: l.remainingQuantity, costPerShare: l.buyPrice + l.buyCharges / l.originalQuantity, source: "books" });
        byIsin.set(l.isin, cur);
      }
      sources.push({ account: info.label, source: stmt ? "Our books (statement has no open holdings yet)" : "Our books only: add Angel's tax P&L for full history", connected: info.connected });
      t.realisedNote ??= "Our FIFO books";
    }

    for (const [isin, cur] of byIsin) {
      let lots = cur.lots.filter((l) => l.quantity > 1e-9);
      const key = `${a.id}|${isin}`;
      const books = lots.reduce((s, l) => s + l.quantity, 0);
      let warning: string | undefined;
      let blocked: string | undefined;
      // Match Angel's live quantity where we have it: trades we have not imported yet.
      if (snapAccounts.has(a.id)) {
        const angel = snapQty.get(key);
        const aq = angel?.qty ?? 0;
        if (aq > books + 1e-6) {
          const extra = aq - books;
          const cost = angel && angel.avg > 0 ? Math.max(0, (aq * angel.avg - lots.reduce((s, l) => s + l.quantity * l.costPerShare, 0)) / extra) : 0;
          if (cost > 0) {
            lots = [...lots, { buyDate: null, term: "ST", quantity: extra, costPerShare: cost, source: "angel" }];
            warning = `${extra} recent shares are not in our trades yet; counted as short term at Angel's average cost.`;
          } else blocked = `Angel holds ${aq} but our books show ${books}. Import the latest contract notes.`;
        } else if (aq < books - 1e-6) {
          let drop = books - aq;
          lots = lots.map((l) => ({ ...l }));
          while (drop > 1e-9 && lots.length) {
            const take = Math.min(drop, lots[0].quantity);
            lots[0].quantity -= take;
            drop -= take;
            if (lots[0].quantity <= 1e-9) lots.shift();
          }
          warning = `${books - aq} shares were sold in trades not imported yet; the oldest were removed. Their gain is not in the realised figures.`;
          if (aq <= 0) continue;
        }
      }
      if (lots.length === 0) continue;
      const qty = lots.reduce((s, l) => s + l.quantity, 0);
      let price = priceByIsin.get(isin) ?? liveByBase.get(cur.symbol) ?? 0;
      let priceNote: string | undefined;
      if (!(price > 0) && cur.closing > 0) {
        price = cur.closing;
        priceNote = `Price is Angel's closing rate on ${asOf}.`;
      }
      if (!(price > 0)) blocked ??= "No current price yet.";
      if (deliveryTrades.some((tr) => tr.brokerAccountId === a.id && tr.isin === isin && istToday(new Date(tr.tradeDateTime)) === today))
        blocked ??= "Traded in this account today. A sale now would be squared off against it as intraday.";
      if (pendingBaskets.some((b) => b.legs.some((l) => l.brokerAccountId === a.id && baseSymbol(l.symbol) === cur.symbol)))
        blocked ??= "Sold for harvesting already; waiting for the buy-back.";
      const noOrders = info.canTrade ? undefined : "This account is not connected to Angel on the office PC, so this is a plan only.";
      positions.push({ key, taxpayer: t.key, brokerAccountId: a.id, account: info.label, symbol: cur.symbol, isin, price, lots, blocked, noOrders, warning, priceNote });
      positionMeta[key] = { brokerAccountId: a.id, base: cur.symbol, quantity: qty, canOrder: info.canTrade };
    }
  }
  for (const [k, list] of notes) {
    const t = taxpayers.get(k);
    if (t) t.realisedNote = `${t.realisedNote ?? ""} · ${list.join(" ")}`;
  }

  const plan = planHarvest([...taxpayers.values()].sort((x, y) => x.name.localeCompare(y.name)), positions, today, {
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

  return { financialYear: fy.key, plan, buybacks, positionMeta, sources: sources.sort((x, y) => x.account.localeCompare(y.account)) };
}

async function latestSnapshots(tenantId: string) {
  const db = getDb();
  const latest = await db.holdingSnapshot.groupBy({ by: ["brokerAccountId"], where: { tenantId }, _max: { asOf: true } });
  if (latest.length === 0) return [];
  const rows = await db.holdingSnapshot.findMany({
    where: { tenantId, OR: latest.map((l) => ({ brokerAccountId: l.brokerAccountId, asOf: l._max.asOf ?? undefined })) },
    include: { instrument: { select: { isin: true } } },
  });
  return rows.map((r) => ({ brokerAccountId: r.brokerAccountId, isin: r.instrument.isin, quantity: num(r.quantity), avgPrice: num(r.avgPrice), ltp: num(r.ltp) }));
}

async function liveQuotesByBase(db: ReturnType<typeof getDb>, bases: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (bases.length === 0) return out;
  const insts = await db.brokerInstrument.findMany({ where: { exchange: "NSE", symbol: { in: bases.map((b) => `${b}-EQ`) } }, select: { token: true, symbol: true } });
  if (insts.length === 0) return out;
  const quotes = await db.liveQuote.findMany({ where: { exchange: "NSE", token: { in: insts.map((i) => i.token) } }, select: { token: true, ltp: true } });
  const ltp = new Map(quotes.map((q) => [q.token, num(q.ltp)]));
  for (const i of insts) {
    const p = ltp.get(i.token);
    if (p && p > 0) out.set(baseSymbol(i.symbol), p);
  }
  return out;
}
