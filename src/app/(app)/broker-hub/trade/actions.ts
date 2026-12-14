"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { canApproveOrder, checkersRequired, evaluateOrder } from "@/lib/controlPanel/evaluateOrder";
import { marketClosedReason, orderTagFor, priceBandProblem, segmentForExchange, validateTicket, type DbTradingSegment } from "@/lib/trading/angelRules";
import { recordStatusChange } from "@/lib/trading/orderLog";
import { requireSession } from "@/server/auth/session";
import { listApprovalPolicies, listPermissionGrants } from "@/server/data/controlPanel";
import { searchInstruments, type InstrumentOption } from "@/server/data/trading";
import { getDb } from "@/server/db";
import type { TradingSegment } from "@/types/controlPanel";

const PATH = "/broker-hub/trade";

export interface TicketState {
  ok?: string;
  error?: string;
}

const toUiSegment = (s: DbTradingSegment) => s.toLowerCase() as TradingSegment;

function istHhmm(date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

export async function findInstruments(query: string): Promise<InstrumentOption[]> {
  await requireSession();
  return searchInstruments(query);
}

/** Create an order from the ticket: validate, apply the control-panel rules, then queue it or hold it for approval. */
export async function submitOrder(_prev: TicketState, form: FormData): Promise<TicketState> {
  const { user, tenant } = await requireSession();
  const db = getDb();

  const brokerAccountId = String(form.get("account") ?? "");
  const exchange = String(form.get("exchange") ?? "");
  const token = String(form.get("token") ?? "");
  const side = String(form.get("side") ?? "") === "SELL" ? "SELL" : "BUY";
  const productType = String(form.get("productType") ?? "");
  const quantity = Number(form.get("quantity"));
  const limitPrice = Number(form.get("price"));

  const account = await db.brokerAccount.findFirst({
    where: { id: brokerAccountId, tenantId: tenant.id, credentialRef: { startsWith: "vault:angel/" } },
  });
  if (!account) return { error: "Choose an Angel account." };
  const instrument = await db.brokerInstrument.findFirst({ where: { exchange, token } });
  if (!instrument) return { error: "Choose a symbol from the list." };
  const segment = segmentForExchange(instrument.exchange);
  if (!segment) return { error: "This exchange is not supported." };

  const problems = validateTicket({
    segment,
    productType,
    quantity,
    limitPrice,
    lotSize: instrument.lotSize,
    tickSize: Number(instrument.tickSize),
  });
  if (problems.length) return { error: problems.join(" ") };

  // Checks that would otherwise only fail at the exchange.
  const closed = marketClosedReason(instrument.exchange);
  if (closed) return { error: closed };
  const live = await db.liveQuote.findUnique({ where: { exchange_token: { exchange, token } } });
  if (live && Date.now() - live.updatedAt.getTime() < 10 * 60_000) {
    const band = priceBandProblem(limitPrice, Number(live.lowerCircuit), Number(live.upperCircuit));
    if (band) return { error: band };
  }

  const orderValue = quantity * limitPrice;
  const todays = await db.order.findMany({
    where: {
      tenantId: tenant.id,
      brokerAccountId,
      createdById: user.id,
      createdAt: { gte: new Date(Date.now() - 86_400_000) },
      status: { notIn: ["REJECTED", "CANCELLED", "DRAFT"] },
    },
    select: { quantity: true, limitPrice: true, createdAt: true },
  });
  const turnoverToday = todays
    .filter((o) => istDay(o.createdAt) === istDay(new Date()))
    .reduce((sum, o) => sum + Number(o.quantity) * Number(o.limitPrice ?? 0), 0);

  const [grants, policies] = await Promise.all([listPermissionGrants(), listApprovalPolicies()]);
  const decision = evaluateOrder(
    { userId: user.id, brokerAccountId, segment: toUiSegment(segment), orderValue, submittedAt: istHhmm(), turnoverToday },
    grants,
    policies,
  );
  if (!decision.allowed) return { error: decision.reasons.join(" ") };

  const liveTrading = (await db.featureFlag.findUnique({ where: { tenantId_key: { tenantId: tenant.id, key: "controlledTrading" } } }))?.enabled;
  if (!liveTrading) {
    return { error: "Live trading is switched off, so nothing can be sent to Angel. A Family Admin can switch it on at the top of this page." };
  }

  const checkers = checkersRequired(decision.requirement);
  const created = await db.order.create({
    data: {
      tenantId: tenant.id,
      brokerAccountId,
      symbol: instrument.symbol,
      exchange: instrument.exchange,
      symbolToken: instrument.token,
      segment,
      productType,
      side,
      orderType: "LIMIT",
      validity: "DAY",
      quantity: new Prisma.Decimal(quantity),
      limitPrice: new Prisma.Decimal(limitPrice),
      status: "DRAFT",
      createdById: user.id,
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
          ? `Waiting for ${checkers} approver${checkers > 1 ? "s" : ""}. ${decision.reasons.join(" ")}`
          : "Approved automatically. The office PC is sending it to Angel.",
    },
    { id: user.id, label: user.email },
  );
  revalidatePath(PATH);
  return {
    ok:
      checkers > 0
        ? `${side} ${quantity} ${instrument.symbol} at ${limitPrice} is waiting for approval.`
        : `${side} ${quantity} ${instrument.symbol} at ${limitPrice} is queued for Angel.`,
  };
}

function istDay(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

async function loadOrder(id: string, tenantId: string) {
  return getDb().order.findFirst({ where: { id, tenantId } });
}

/** A checker approves an order. The maker can never approve their own order. */
export async function approveOrder(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const order = await loadOrder(String(form.get("orderId")), tenant.id);
  if (!order || order.status !== "PENDING_APPROVAL" || !order.segment) return;
  const grants = await listPermissionGrants();
  const allowed = canApproveOrder(
    user.id,
    { userId: order.createdById ?? "", brokerAccountId: order.brokerAccountId, segment: toUiSegment(order.segment) },
    grants,
    order.approverIds,
  );
  if (!allowed) {
    await getDb().order.update({ where: { id: order.id }, data: { statusReason: "You cannot approve this order (your own order, already approved by you, or no approval permission)." } });
    revalidatePath(PATH);
    return;
  }
  const approvers = [...order.approverIds, user.id];
  const done = approvers.length >= order.checkersRequired;
  if (done) {
    await recordStatusChange(getDb(), order, "QUEUED", "PORTAL", { approverIds: approvers, statusReason: `Approved by ${user.name}. The office PC is sending it to Angel.` }, { id: user.id, label: user.email });
  } else {
    await getDb().order.update({ where: { id: order.id }, data: { approverIds: approvers, statusReason: `Approved by ${user.name}; one more approval needed.` } });
    await appendAudit(getDb(), { tenantId: tenant.id, actor: user.email, action: "ORDER_APPROVED_PARTLY", entity: `Order · ${order.symbol} · ${order.id}` });
  }
  revalidatePath(PATH);
}

export async function rejectOrder(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const order = await loadOrder(String(form.get("orderId")), tenant.id);
  if (!order || order.status !== "PENDING_APPROVAL") return;
  if (order.createdById !== user.id) {
    const grants = await listPermissionGrants();
    const may = order.segment && canApproveOrder(user.id, { userId: order.createdById ?? "", brokerAccountId: order.brokerAccountId, segment: toUiSegment(order.segment) }, grants, []);
    if (!may) return;
  }
  const withdrawn = order.createdById === user.id;
  await recordStatusChange(
    getDb(),
    order,
    "CANCELLED",
    "PORTAL",
    { statusReason: withdrawn ? `Withdrawn by ${user.name} before approval.` : `Not approved by ${user.name}.` },
    { id: user.id, label: user.email },
  );
  revalidatePath(PATH);
}

/** Ask the office PC to cancel an open order at Angel. */
export async function cancelOrder(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const order = await loadOrder(String(form.get("orderId")), tenant.id);
  if (!order) return;
  if (order.status === "QUEUED") {
    await recordStatusChange(getDb(), order, "CANCELLED", "PORTAL", { statusReason: `Cancelled by ${user.name} before it was sent.` }, { id: user.id, label: user.email });
  } else if (order.status === "PLACED" || order.status === "PARTIALLY_FILLED") {
    const grants = await listPermissionGrants();
    const may = grants.some(
      (g) => g.active && g.userId === user.id && g.canCancel && (g.brokerAccountId === null || g.brokerAccountId === order.brokerAccountId),
    );
    if (!may && order.createdById !== user.id) return;
    await getDb().order.update({ where: { id: order.id }, data: { cancelRequestedAt: new Date(), statusReason: "Cancellation requested; the office PC is sending it to Angel." } });
    await appendAudit(getDb(), { tenantId: tenant.id, actor: user.email, action: "ORDER_CANCEL_REQUESTED", entity: `Order · ${order.symbol} · ${order.id}` });
  }
  revalidatePath(PATH);
}

/** Family Admin only: switch live trading on or off for the family. */
export async function setLiveTrading(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  if (user.role !== "family_admin") return;
  const enabled = String(form.get("enabled")) === "on";
  await getDb().featureFlag.upsert({
    where: { tenantId_key: { tenantId: tenant.id, key: "controlledTrading" } },
    update: { enabled },
    create: { tenantId: tenant.id, key: "controlledTrading", label: "Controlled Trading", enabled, scope: "TENANT" },
  });
  await appendAudit(getDb(), {
    tenantId: tenant.id,
    actor: user.email,
    action: enabled ? "LIVE_TRADING_ON" : "LIVE_TRADING_OFF",
    entity: "Feature flag · controlledTrading",
  });
  revalidatePath(PATH);
}
