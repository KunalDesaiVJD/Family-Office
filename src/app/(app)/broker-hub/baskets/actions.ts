"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import type { EstimateParams, EstimateResult } from "@/lib/trading/engineRequests";
import { PRODUCT_TYPES, segmentForExchange, validateTicket } from "@/lib/trading/angelRules";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { askEngine, type EngineAnswer } from "@/server/trading/askEngine";
import { createLimitOrder } from "@/server/trading/createOrder";

const PATH = "/broker-hub/baskets";
export interface BasketState {
  ok?: string;
  error?: string;
}

export async function createBasket(_prev: BasketState, form: FormData): Promise<BasketState> {
  const { user, tenant } = await requireSession();
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (!name) return { error: "Give the basket a name." };
  await getDb().basket.create({ data: { tenantId: tenant.id, name, createdById: user.id } });
  revalidatePath(PATH);
  return { ok: `Basket "${name}" created.` };
}

async function draftBasket(id: string, tenantId: string) {
  return getDb().basket.findFirst({ where: { id, tenantId, status: "DRAFT" }, include: { legs: true } });
}

export interface LegInput {
  basketId: string;
  brokerAccountId: string;
  exchange: string;
  token: string;
  side: "BUY" | "SELL";
  productType: string;
  quantity: number;
  limitPrice: number;
}

/** Add one leg (used by the basket form and the option chain). */
export async function addBasketLeg(input: LegInput): Promise<BasketState> {
  const { tenant } = await requireSession();
  const db = getDb();
  const basket = await draftBasket(input.basketId, tenant.id);
  if (!basket) return { error: "Choose a basket that has not been sent yet." };
  if (basket.legs.length >= 25) return { error: "A basket holds up to 25 orders." };
  const account = await db.brokerAccount.findFirst({ where: { id: input.brokerAccountId, tenantId: tenant.id } });
  if (!account) return { error: "Choose an account." };
  const instrument = await db.brokerInstrument.findFirst({ where: { exchange: input.exchange, token: input.token } });
  if (!instrument) return { error: "Choose a symbol from the list." };
  const segment = segmentForExchange(instrument.exchange);
  if (!segment) return { error: "This exchange is not supported." };
  const productType = PRODUCT_TYPES[segment].includes(input.productType) ? input.productType : PRODUCT_TYPES[segment][0];
  const problems = validateTicket({
    segment,
    productType,
    quantity: input.quantity,
    limitPrice: input.limitPrice,
    lotSize: instrument.lotSize,
    tickSize: Number(instrument.tickSize),
  });
  if (problems.length) return { error: problems.join(" ") };
  await db.basketLeg.create({
    data: {
      basketId: basket.id,
      brokerAccountId: account.id,
      exchange: instrument.exchange,
      symbolToken: instrument.token,
      symbol: instrument.symbol,
      side: input.side === "SELL" ? "SELL" : "BUY",
      productType,
      quantity: new Prisma.Decimal(input.quantity),
      limitPrice: new Prisma.Decimal(input.limitPrice),
      position: basket.legs.length,
    },
  });
  revalidatePath(PATH);
  return { ok: `${input.side === "SELL" ? "Sell" : "Buy"} ${input.quantity} ${instrument.symbol} added to "${basket.name}".` };
}

export async function removeBasketLeg(form: FormData): Promise<void> {
  const { tenant } = await requireSession();
  const leg = await getDb().basketLeg.findFirst({
    where: { id: String(form.get("legId")), basket: { tenantId: tenant.id, status: "DRAFT" } },
  });
  if (leg) await getDb().basketLeg.delete({ where: { id: leg.id } });
  revalidatePath(PATH);
}

export async function deleteBasket(form: FormData): Promise<void> {
  const { tenant } = await requireSession();
  const basket = await draftBasket(String(form.get("basketId")), tenant.id);
  if (basket) await getDb().basket.delete({ where: { id: basket.id } });
  revalidatePath(PATH);
}

export interface AccountEstimate {
  account: string;
  answer: EngineAnswer<EstimateResult>;
}

/** Margin and charges for the basket, worked out by Angel for each account. */
export async function estimateBasket(basketId: string): Promise<AccountEstimate[]> {
  const { user, tenant } = await requireSession();
  const basket = await getDb().basket.findFirst({ where: { id: basketId, tenantId: tenant.id }, include: { legs: true } });
  if (!basket || basket.legs.length === 0) return [];
  const byAccount = new Map<string, EstimateParams>();
  for (const l of basket.legs) {
    const p = byAccount.get(l.brokerAccountId) ?? { brokerAccountId: l.brokerAccountId, legs: [] };
    p.legs.push({
      exchange: l.exchange,
      token: l.symbolToken,
      symbol: l.symbol,
      side: l.side,
      productType: l.productType,
      quantity: Number(l.quantity),
      price: Number(l.limitPrice),
    });
    byAccount.set(l.brokerAccountId, p);
  }
  return Promise.all(
    Array.from(byAccount.values()).map(async (params) => ({
      account: params.brokerAccountId,
      answer: await askEngine<EstimateResult>({ tenantId: tenant.id, userId: user.id, kind: "ESTIMATE", params, brokerAccountId: params.brokerAccountId }),
    })),
  );
}

/**
 * Send the basket: every leg becomes an ordinary limit order with the usual
 * checks and approvals. Legs that fail a check are reported and skipped.
 */
export async function submitBasket(_prev: BasketState, form: FormData): Promise<BasketState> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const basket = await draftBasket(String(form.get("basketId")), tenant.id);
  if (!basket) return { error: "This basket was already sent." };
  if (basket.legs.length === 0) return { error: "Add at least one order to the basket." };
  const claimed = await db.basket.updateMany({ where: { id: basket.id, status: "DRAFT" }, data: { status: "SUBMITTED", submittedAt: new Date() } });
  if (claimed.count === 0) return { error: "This basket was already sent." };

  const legs = [...basket.legs].sort((a, b) => a.position - b.position);
  const failures: string[] = [];
  let queued = 0;
  let waiting = 0;
  for (const leg of legs) {
    const res = await createLimitOrder(
      { tenantId: tenant.id, user },
      {
        brokerAccountId: leg.brokerAccountId,
        exchange: leg.exchange,
        token: leg.symbolToken,
        side: leg.side,
        productType: leg.productType,
        quantity: Number(leg.quantity),
        limitPrice: Number(leg.limitPrice),
      },
      `Basket "${basket.name}". `,
    );
    if (res.ok) {
      await db.basketLeg.update({ where: { id: leg.id }, data: { orderId: res.orderId } });
      if (res.queued) queued++;
      else waiting++;
    } else {
      failures.push(`${leg.symbol}: ${res.error}`);
    }
  }
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "BASKET_SUBMITTED",
    entity: `Basket · ${basket.name} · ${basket.id}`,
    detail: `${queued} queued, ${waiting} awaiting approval, ${failures.length} not accepted`,
  });
  revalidatePath(PATH);
  revalidatePath("/broker-hub/trade");
  const summary = `${queued} queued for Angel, ${waiting} awaiting approval.`;
  return failures.length ? { error: `${summary} Not accepted: ${failures.join(" · ")}` } : { ok: summary };
}
