"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { getHarvestData, istToday, parseHarvestSettings } from "@/server/data/harvest";
import { num } from "@/server/data/mappers";
import { cashInstrument } from "@/server/data/stockView";
import { sendBasketLegs } from "@/server/trading/sendLegs";

const PATH = "/tax-centre/harvesting";
const MAX_LEGS = 25;
/** Sell a little under and buy a little over the last price so the limit order fills. */
const PRICE_BUFFER = 0.002;

export interface HarvestActionResult {
  ok?: string;
  error?: string;
}

export interface HarvestPick {
  positionKey: string;
  quantity: number;
}

function toTick(price: number, tick: number, dir: "down" | "up"): number {
  const t = tick > 0 ? tick : 0.05;
  const steps = dir === "down" ? Math.floor(price / t + 1e-9) : Math.ceil(price / t - 1e-9);
  return Number((steps * t).toFixed(4));
}

/** 09:15 IST on the next weekday after today (exchange holidays are caught by Angel). */
function nextTradingOpen(now = new Date()): Date {
  const [y, m, d] = istToday(now).split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  do day.setUTCDate(day.getUTCDate() + 1);
  while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  return new Date(day.getTime() + (9 * 60 + 15 - 330) * 60_000);
}

async function latestPrice(exchange: string, token: string, fallback: number): Promise<number> {
  const q = await getDb().liveQuote.findUnique({ where: { exchange_token: { exchange, token } } });
  const ltp = q ? num(q.ltp) : 0;
  return ltp > 0 ? ltp : fallback;
}

/**
 * Sell today: one limit sell per ticked suggestion, sent as a harvesting
 * basket through the normal order checks and approvals, plus a matching
 * buy-back basket kept as a draft until the next trading day.
 */
export async function startHarvest(picks: HarvestPick[], query: Record<string, string>): Promise<HarvestActionResult> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const clean = picks.filter((p) => Number.isInteger(p.quantity) && p.quantity > 0);
  if (clean.length === 0) return { error: "Tick at least one suggestion." };

  // Re-check every pick against fresh books, so a stale screen cannot oversell.
  const data = await getHarvestData(parseHarvestSettings(query));
  if (!data) return { error: "Sign in again." };
  const blocked = new Map(data.plan.blocked.map((b) => [b.positionKey, b.reason]));
  const priceOf = new Map(data.plan.lots.map((l) => [l.positionKey, l.price]));

  const legs: { brokerAccountId: string; exchange: string; token: string; symbol: string; quantity: number; sellPrice: number; tick: number }[] = [];
  const problems: string[] = [];
  for (const p of clean) {
    const meta = data.positionMeta[p.positionKey];
    if (!meta) {
      problems.push("A ticked holding is no longer in the books.");
      continue;
    }
    if (!meta.canOrder) {
      problems.push(`${meta.base}: this account is not connected to Angel on the office PC.`);
      continue;
    }
    if (blocked.has(p.positionKey)) {
      problems.push(`${meta.base}: ${blocked.get(p.positionKey)}`);
      continue;
    }
    if (p.quantity > meta.quantity) {
      problems.push(`${meta.base}: only ${meta.quantity} shares held.`);
      continue;
    }
    const inst = await cashInstrument(meta.base);
    if (!inst) {
      problems.push(`${meta.base}: not in Angel's instrument list.`);
      continue;
    }
    const tick = Number(inst.tickSize ?? 0.05) || 0.05;
    const price = await latestPrice(inst.exchange, inst.token, priceOf.get(p.positionKey) ?? 0);
    if (!(price > 0)) {
      problems.push(`${meta.base}: no price.`);
      continue;
    }
    legs.push({ brokerAccountId: meta.brokerAccountId, exchange: inst.exchange, token: inst.token, symbol: inst.symbol, quantity: p.quantity, sellPrice: toTick(price * (1 - PRICE_BUFFER), tick, "down"), tick });
  }
  if (legs.length === 0) return { error: problems.join(" · ") || "Nothing to send." };

  const today = istToday();
  const notBefore = nextTradingOpen();
  let queued = 0;
  let waiting = 0;
  const failures: string[] = [...problems];
  for (let i = 0; i < legs.length; i += MAX_LEGS) {
    const chunk = legs.slice(i, i + MAX_LEGS);
    const part = legs.length > MAX_LEGS ? ` (${i / MAX_LEGS + 1})` : "";
    const sell = await db.basket.create({
      data: {
        tenantId: tenant.id,
        name: `Tax harvest ${today}: sell ${chunk.length}${part}`,
        status: "SUBMITTED",
        submittedAt: new Date(),
        createdById: user.id,
        purpose: "TAX_HARVEST_SELL",
        legs: {
          create: chunk.map((l, n) => ({
            brokerAccountId: l.brokerAccountId,
            exchange: l.exchange,
            symbolToken: l.token,
            symbol: l.symbol,
            side: "SELL" as const,
            productType: "DELIVERY",
            quantity: new Prisma.Decimal(l.quantity),
            limitPrice: new Prisma.Decimal(l.sellPrice),
            position: n,
          })),
        },
      },
    });
    await db.basket.create({
      data: {
        tenantId: tenant.id,
        name: `Tax harvest ${today}: buy back ${chunk.length}${part}`,
        status: "DRAFT",
        createdById: user.id,
        purpose: "TAX_HARVEST_BUYBACK",
        linkedBasketId: sell.id,
        notBefore,
        legs: {
          create: chunk.map((l, n) => ({
            brokerAccountId: l.brokerAccountId,
            exchange: l.exchange,
            symbolToken: l.token,
            symbol: l.symbol,
            side: "BUY" as const,
            productType: "DELIVERY",
            quantity: new Prisma.Decimal(l.quantity),
            limitPrice: new Prisma.Decimal(l.sellPrice),
            position: n,
          })),
        },
      },
    });
    const res = await sendBasketLegs({ tenantId: tenant.id, user }, sell.id, "Tax harvesting: sell today, buy back next trading day. ");
    queued += res.queued;
    waiting += res.waiting;
    failures.push(...res.failures);
  }
  revalidatePath(PATH);
  revalidatePath("/broker-hub/baskets");
  revalidatePath("/broker-hub/trade");
  const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(notBefore);
  const summary = `${queued} sell order${queued === 1 ? "" : "s"} sent to the office PC for Angel, ${waiting} awaiting approval. The buy-back opens ${when}.`;
  return failures.length ? { error: `${summary} Not sent: ${failures.join(" · ")}` } : { ok: summary };
}

/**
 * Buy back what was actually sold: each leg's quantity becomes the sell
 * order's filled quantity, priced at the latest LTP. Only from the next
 * trading day, so the pair is never squared off as intraday.
 */
export async function sendBuyback(basketId: string): Promise<HarvestActionResult> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const basket = await db.basket.findFirst({
    where: { id: basketId, tenantId: tenant.id, purpose: "TAX_HARVEST_BUYBACK", status: "DRAFT" },
    include: { legs: { orderBy: { position: "asc" } } },
  });
  if (!basket) return { error: "This buy-back was already sent." };
  if (basket.notBefore && basket.notBefore > new Date()) return { error: "The buy-back opens on the next trading day, after the sale has settled out of intraday." };
  const sell = basket.linkedBasketId
    ? await db.basket.findFirst({ where: { id: basket.linkedBasketId, tenantId: tenant.id }, include: { legs: { orderBy: { position: "asc" }, include: { order: true } } } })
    : null;
  if (!sell) return { error: "The matching sale was not found." };
  const open = sell.legs.filter((l) => l.order && ["QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED", "PENDING_APPROVAL"].includes(l.order.status));
  if (open.length) return { error: `${open.length} sell order${open.length > 1 ? "s are" : " is"} still open. Wait until they are filled or cancelled.` };

  const notes: string[] = [];
  for (const [i, leg] of basket.legs.entries()) {
    const sold = sell.legs[i]?.order ? num(sell.legs[i].order!.filledQuantity) : 0;
    if (sold <= 0) {
      await db.basketLeg.delete({ where: { id: leg.id } });
      notes.push(`${leg.symbol}: nothing was sold`);
      continue;
    }
    const inst = await db.brokerInstrument.findFirst({ where: { exchange: leg.exchange, token: leg.symbolToken } });
    const price = await latestPrice(leg.exchange, leg.symbolToken, num(leg.limitPrice));
    await db.basketLeg.update({
      where: { id: leg.id },
      data: { quantity: new Prisma.Decimal(sold), limitPrice: new Prisma.Decimal(toTick(price * (1 + PRICE_BUFFER), Number(inst?.tickSize ?? 0.05), "up")) },
    });
  }
  const remaining = await db.basketLeg.count({ where: { basketId: basket.id } });
  const claimed = await db.basket.updateMany({ where: { id: basket.id, status: "DRAFT" }, data: { status: "SUBMITTED", submittedAt: new Date() } });
  if (claimed.count === 0) return { error: "This buy-back was already sent." };
  if (remaining === 0) {
    await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "BASKET_SUBMITTED", entity: `Basket · ${basket.name} · ${basket.id}`, detail: "Closed: nothing was sold" });
    revalidatePath(PATH);
    return { ok: "Nothing to buy back: none of the sales were filled." };
  }
  const res = await sendBasketLegs({ tenantId: tenant.id, user }, basket.id, "Tax harvesting buy-back. ");
  revalidatePath(PATH);
  revalidatePath("/broker-hub/baskets");
  revalidatePath("/broker-hub/trade");
  const summary = `${res.queued} buy-back order${res.queued === 1 ? "" : "s"} sent to the office PC for Angel, ${res.waiting} awaiting approval.${notes.length ? ` ${notes.join(" · ")}.` : ""}`;
  return res.failures.length ? { error: `${summary} Not sent: ${res.failures.join(" · ")}` } : { ok: summary };
}

/** Drop a buy-back that is no longer wanted (the shares stay sold). */
export async function cancelBuyback(basketId: string): Promise<HarvestActionResult> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const b = await db.basket.findFirst({ where: { id: basketId, tenantId: tenant.id, purpose: "TAX_HARVEST_BUYBACK", status: "DRAFT" } });
  if (!b) return { error: "This buy-back was already sent or removed." };
  await db.basket.delete({ where: { id: b.id } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "BASKET_DELETED", entity: `Basket · ${b.name} · ${b.id}`, detail: "Tax harvesting buy-back dropped" });
  revalidatePath(PATH);
  return { ok: "Buy-back dropped. The sold shares will not be bought back." };
}

export interface ProfileInput {
  taxpayerKey: string;
  surcharge: number;
  bfStLoss: number;
  bfLtLoss: number;
  otherSt: number;
  otherLt: number;
}

/** Save one taxpayer's surcharge band, brought-forward losses and gains outside these accounts. */
export async function saveHarvestProfile(input: ProfileInput): Promise<HarvestActionResult> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
  if (![0, 0.1, 0.15].includes(input.surcharge)) return { error: "Choose a surcharge band." };
  if ([input.bfStLoss, input.bfLtLoss].some((v) => v < 0)) return { error: "Enter brought-forward losses as positive amounts." };
  const data = {
    surcharge: input.surcharge,
    bfStLoss: new Prisma.Decimal(n(input.bfStLoss)),
    bfLtLoss: new Prisma.Decimal(n(input.bfLtLoss)),
    otherSt: new Prisma.Decimal(n(input.otherSt)),
    otherLt: new Prisma.Decimal(n(input.otherLt)),
    updatedById: user.id,
  };
  await db.harvestProfile.upsert({
    where: { tenantId_taxpayerKey: { tenantId: tenant.id, taxpayerKey: input.taxpayerKey.slice(0, 64) } },
    update: data,
    create: { tenantId: tenant.id, taxpayerKey: input.taxpayerKey.slice(0, 64), ...data },
  });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "HARVEST_PROFILE_SAVED",
    entity: `Harvest profile · ${input.taxpayerKey}`,
    detail: `Surcharge ${input.surcharge * 100}%, b/f ST loss ${n(input.bfStLoss)}, b/f LT loss ${n(input.bfLtLoss)}, other ST ${n(input.otherSt)}, other LT ${n(input.otherLt)}`,
  });
  revalidatePath(PATH);
  return { ok: "Saved. The plan has been worked out again." };
}
