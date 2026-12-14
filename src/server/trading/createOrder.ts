import "server-only";

import { Prisma } from "@prisma/client";

import { checkersRequired, evaluateOrder } from "@/lib/controlPanel/evaluateOrder";
import { findActiveHalt, haltMessage } from "@/lib/trading/killSwitch";
import { orderTagFor, segmentForExchange, validateTicket, type DbTradingSegment } from "@/lib/trading/angelRules";
import { recordStatusChange } from "@/lib/trading/orderLog";
import { listApprovalPolicies, listPermissionGrants } from "@/server/data/controlPanel";
import { getDb } from "@/server/db";
import type { TradingSegment } from "@/types/controlPanel";

export interface NewOrder {
  brokerAccountId: string;
  exchange: string;
  token: string;
  side: "BUY" | "SELL";
  productType: string;
  quantity: number;
  limitPrice: number;
}

export type CreateOrderResult =
  | { ok: true; orderId: string; queued: boolean; message: string }
  | { ok: false; error: string };

const toUiSegment = (s: DbTradingSegment) => s.toLowerCase() as TradingSegment;

export function istHhmm(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

export function istDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Today's order value for this user and account, for the daily turnover cap. */
export async function turnoverToday(tenantId: string, userId: string, brokerAccountId: string): Promise<number> {
  const todays = await getDb().order.findMany({
    where: {
      tenantId,
      brokerAccountId,
      createdById: userId,
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
      status: { notIn: ["REJECTED", "CANCELLED", "DRAFT"] },
    },
    select: { quantity: true, limitPrice: true, createdAt: true },
  });
  const today = istDay(new Date());
  return todays
    .filter((o) => istDay(o.createdAt) === today)
    .reduce((sum, o) => sum + Number(o.quantity) * Number(o.limitPrice ?? 0), 0);
}

/**
 * Create one limit order with the same checks as the Trade ticket: kill
 * switch, lot and tick size, the user's permission grant and the approval
 * policy. It is then queued for the office PC or held for approval.
 */
export async function createLimitOrder(
  ctx: { tenantId: string; user: { id: string; email: string } },
  input: NewOrder,
  note = "",
): Promise<CreateOrderResult> {
  const db = getDb();
  const account = await db.brokerAccount.findFirst({
    where: { id: input.brokerAccountId, tenantId: ctx.tenantId, credentialRef: { startsWith: "vault:angel/" } },
  });
  if (!account) return { ok: false, error: "Choose an Angel account." };
  const halt = await findActiveHalt(db, ctx.tenantId, account.id);
  if (halt) return { ok: false, error: haltMessage(halt) };
  const instrument = await db.brokerInstrument.findFirst({ where: { exchange: input.exchange, token: input.token } });
  if (!instrument) return { ok: false, error: "Symbol not found in Angel's instrument list." };
  const segment = segmentForExchange(instrument.exchange);
  if (!segment) return { ok: false, error: "This exchange is not supported." };

  const problems = validateTicket({
    segment,
    productType: input.productType,
    quantity: input.quantity,
    limitPrice: input.limitPrice,
    lotSize: instrument.lotSize,
    tickSize: Number(instrument.tickSize),
  });
  if (problems.length) return { ok: false, error: problems.join(" ") };

  const orderValue = input.quantity * input.limitPrice;
  const [grants, policies, turnover] = await Promise.all([
    listPermissionGrants(),
    listApprovalPolicies(),
    turnoverToday(ctx.tenantId, ctx.user.id, account.id),
  ]);
  const decision = evaluateOrder(
    { userId: ctx.user.id, brokerAccountId: account.id, segment: toUiSegment(segment), orderValue, submittedAt: istHhmm(), turnoverToday: turnover },
    grants,
    policies,
  );
  if (!decision.allowed) return { ok: false, error: decision.reasons.join(" ") };

  const checkers = checkersRequired(decision.requirement);
  const created = await db.order.create({
    data: {
      tenantId: ctx.tenantId,
      brokerAccountId: account.id,
      symbol: instrument.symbol,
      exchange: instrument.exchange,
      symbolToken: instrument.token,
      segment,
      productType: input.productType,
      side: input.side,
      orderType: "LIMIT",
      validity: "DAY",
      quantity: new Prisma.Decimal(input.quantity),
      limitPrice: new Prisma.Decimal(input.limitPrice),
      status: "DRAFT",
      createdById: ctx.user.id,
      checkersRequired: checkers,
      statusReason: decision.reasons.join(" "),
    },
  });
  await db.order.update({ where: { id: created.id }, data: { orderTag: orderTagFor(created.id) } });
  const target = checkers > 0 ? "PENDING_APPROVAL" : "QUEUED";
  await recordStatusChange(
    db,
    created,
    target,
    "PORTAL",
    {
      statusReason:
        checkers > 0
          ? `Waiting for ${checkers} approver${checkers > 1 ? "s" : ""}. ${note}${decision.reasons.join(" ")}`
          : `${note}Approved automatically. The office PC is sending it to Angel.`,
    },
    { id: ctx.user.id, label: ctx.user.email },
  );
  return {
    ok: true,
    orderId: created.id,
    queued: checkers === 0,
    message: `${input.side} ${input.quantity} ${instrument.symbol} at ${input.limitPrice}: ${checkers > 0 ? "awaiting approval" : "queued"}.`,
  };
}
