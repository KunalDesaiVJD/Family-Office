import "server-only";

import { appendAudit } from "@/lib/auditChain";
import { getDb } from "@/server/db";
import { createLimitOrder } from "./createOrder";

export interface SendSummary {
  queued: number;
  waiting: number;
  failures: string[];
}

/**
 * Turn every leg of a basket into an ordinary limit order (each with its own
 * kill-switch, permission and approval checks), link the orders to the legs,
 * and write one audit entry for the basket. The basket must already be
 * marked SUBMITTED by the caller, so it can never be sent twice.
 */
export async function sendBasketLegs(
  ctx: { tenantId: string; user: { id: string; email: string } },
  basketId: string,
  note: string,
): Promise<SendSummary> {
  const db = getDb();
  const basket = await db.basket.findFirstOrThrow({ where: { id: basketId, tenantId: ctx.tenantId }, include: { legs: { orderBy: { position: "asc" }, include: { brokerAccount: { select: { ownerName: true, clientCode: true } } } } } });
  const summary: SendSummary = { queued: 0, waiting: 0, failures: [] };
  for (const leg of basket.legs) {
    const res = await createLimitOrder(
      ctx,
      {
        brokerAccountId: leg.brokerAccountId,
        exchange: leg.exchange,
        token: leg.symbolToken,
        side: leg.side,
        productType: leg.productType,
        quantity: Number(leg.quantity),
        limitPrice: Number(leg.limitPrice),
      },
      note,
    );
    if (res.ok) {
      await db.basketLeg.update({ where: { id: leg.id }, data: { orderId: res.orderId } });
      if (res.queued) summary.queued++;
      else summary.waiting++;
    } else {
      summary.failures.push(`${leg.symbol}, ${leg.brokerAccount.ownerName} ${leg.brokerAccount.clientCode}: ${res.error}`);
    }
  }
  await appendAudit(db, {
    tenantId: ctx.tenantId,
    actor: ctx.user.email,
    action: "BASKET_SUBMITTED",
    entity: `Basket · ${basket.name} · ${basket.id}`,
    detail: `${summary.queued} queued, ${summary.waiting} awaiting approval, ${summary.failures.length} not accepted`,
  });
  return summary;
}
