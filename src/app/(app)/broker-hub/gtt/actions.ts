"use server";

import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { canApproveOrder, checkersRequired, evaluateOrder } from "@/lib/controlPanel/evaluateOrder";
import { validateGtt, type GttKind } from "@/lib/trading/gttRules";
import { findActiveHalt, haltMessage } from "@/lib/trading/killSwitch";
import { requireSession } from "@/server/auth/session";
import { listApprovalPolicies, listPermissionGrants } from "@/server/data/controlPanel";
import { getDb } from "@/server/db";
import { istHhmm, turnoverToday } from "@/server/trading/createOrder";

const PATH = "/broker-hub/gtt";

export interface GttState {
  ok?: string;
  error?: string;
}

const price = (form: FormData, key: string) => Number(form.get(key) ?? NaN);

/** Save a GTT (single, or target + stop-loss pair), applying the same rules as an order. */
export async function createGtt(_prev: GttState, form: FormData): Promise<GttState> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const brokerAccountId = String(form.get("account") ?? "");
  const exchange = String(form.get("exchange") ?? "");
  const token = String(form.get("token") ?? "");
  const side = String(form.get("side")) === "BUY" ? "BUY" : "SELL";
  const kind: GttKind = String(form.get("kind")) === "OCO" ? "OCO" : "SINGLE";
  const quantity = Number(form.get("quantity"));

  const account = await db.brokerAccount.findFirst({ where: { id: brokerAccountId, tenantId: tenant.id, credentialRef: { startsWith: "vault:angel/" } } });
  if (!account) return { error: "Choose an Angel account." };
  const halt = await findActiveHalt(db, tenant.id, account.id);
  if (halt) return { error: haltMessage(halt) };
  const instrument = await db.brokerInstrument.findFirst({ where: { exchange, token } });
  if (!instrument) return { error: "Choose a share from the list." };

  const single = { trigger: price(form, "trigger"), limit: price(form, "limit") };
  const target = { trigger: price(form, "targetTrigger"), limit: price(form, "targetLimit") };
  const stopLoss = { trigger: price(form, "stopTrigger"), limit: price(form, "stopLimit") };
  const problems = validateGtt({
    exchange: instrument.exchange,
    productType: "DELIVERY",
    side,
    kind,
    quantity,
    tickSize: Number(instrument.tickSize),
    ltp: null,
    single: kind === "SINGLE" ? single : undefined,
    target: kind === "OCO" ? target : undefined,
    stopLoss: kind === "OCO" ? stopLoss : undefined,
  });
  if (problems.length) return { error: problems.join(" ") };

  const legs =
    kind === "SINGLE"
      ? [{ leg: "SINGLE", ...single }]
      : [
          { leg: "TARGET", ...target },
          { leg: "STOP_LOSS", ...stopLoss },
        ];
  const orderValue = quantity * Math.max(...legs.map((l) => l.limit));
  const [grants, policies, turnover] = await Promise.all([listPermissionGrants(), listApprovalPolicies(), turnoverToday(tenant.id, user.id, account.id)]);
  const decision = evaluateOrder(
    { userId: user.id, brokerAccountId: account.id, segment: "equity_cash", orderValue, submittedAt: istHhmm(), turnoverToday: turnover },
    grants,
    policies,
  );
  if (!decision.allowed) return { error: decision.reasons.join(" ") };
  const checkers = checkersRequired(decision.requirement);
  const ocoGroupId = kind === "OCO" ? randomUUID() : null;

  await db.gttRule.createMany({
    data: legs.map((l) => ({
      tenantId: tenant.id,
      brokerAccountId: account.id,
      symbol: instrument.symbol,
      exchange: instrument.exchange,
      symbolToken: instrument.token,
      segment: "EQUITY_CASH" as const,
      productType: "DELIVERY",
      side: side as "BUY" | "SELL",
      quantity: new Prisma.Decimal(quantity),
      triggerPrice: new Prisma.Decimal(l.trigger),
      limitPrice: new Prisma.Decimal(l.limit),
      leg: l.leg,
      ocoGroupId,
      status: checkers > 0 ? ("PENDING_APPROVAL" as const) : ("QUEUED" as const),
      statusReason: checkers > 0 ? `Waiting for ${checkers} approver${checkers > 1 ? "s" : ""}. ${decision.reasons.join(" ")}` : "Approved automatically. The office PC is creating it at Angel.",
      createdById: user.id,
      checkersRequired: checkers,
    })),
  });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "GTT_CREATED",
    entity: `GTT · ${instrument.symbol}`,
    detail: `${side} ${quantity} · ${legs.map((l) => `${l.leg} trigger ${l.trigger} limit ${l.limit}`).join(" · ")}`,
  });
  revalidatePath(PATH);
  return { ok: `GTT for ${side === "BUY" ? "buying" : "selling"} ${quantity} ${instrument.symbol} ${checkers > 0 ? "is waiting for approval" : "is queued for Angel"}.` };
}

/** Rules approved or cancelled together: both legs of a pair, or the single rule. */
async function ruleGroup(id: string, tenantId: string) {
  const db = getDb();
  const rule = await db.gttRule.findFirst({ where: { id, tenantId } });
  if (!rule) return [];
  return rule.ocoGroupId ? db.gttRule.findMany({ where: { tenantId, ocoGroupId: rule.ocoGroupId } }) : [rule];
}

export async function approveGtt(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const group = (await ruleGroup(String(form.get("gttId")), tenant.id)).filter((r) => r.status === "PENDING_APPROVAL");
  if (group.length === 0) return;
  const first = group[0];
  const grants = await listPermissionGrants();
  const allowed = canApproveOrder(user.id, { userId: first.createdById, brokerAccountId: first.brokerAccountId, segment: "equity_cash" }, grants, first.approverIds);
  if (!allowed) return;
  const approvers = [...first.approverIds, user.id];
  const done = approvers.length >= first.checkersRequired;
  await getDb().gttRule.updateMany({
    where: { id: { in: group.map((r) => r.id) }, status: "PENDING_APPROVAL" },
    data: done
      ? { approverIds: approvers, status: "QUEUED", statusReason: `Approved by ${user.name}. The office PC is creating it at Angel.` }
      : { approverIds: approvers, statusReason: `Approved by ${user.name}; one more approval needed.` },
  });
  await appendAudit(getDb(), { tenantId: tenant.id, actor: user.email, action: done ? "GTT_APPROVED" : "GTT_APPROVED_PARTLY", entity: `GTT · ${first.symbol} · ${first.id}` });
  revalidatePath(PATH);
}

/** Decline before approval, or cancel a queued or active rule (both legs of a pair). */
export async function cancelGtt(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const group = await ruleGroup(String(form.get("gttId")), tenant.id);
  if (group.length === 0) return;
  const first = group[0];
  if (first.createdById !== user.id) {
    const grants = await listPermissionGrants();
    const may = grants.some((g) => g.active && g.userId === user.id && (g.canCancel || g.canApprove) && (g.brokerAccountId === null || g.brokerAccountId === first.brokerAccountId));
    if (!may) return;
  }
  const db = getDb();
  const reason = `Cancelled by ${user.name}.`;
  await db.gttRule.updateMany({
    where: { id: { in: group.map((r) => r.id) }, status: { in: ["PENDING_APPROVAL"] } },
    data: { status: "CANCELLED", statusReason: reason },
  });
  await db.gttRule.updateMany({
    where: { id: { in: group.map((r) => r.id) }, status: { in: ["QUEUED", "ACTIVE"] } },
    data: { status: "CANCEL_REQUESTED", statusReason: reason },
  });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "GTT_CANCEL_REQUESTED", entity: `GTT · ${first.symbol} · ${first.id}` });
  revalidatePath(PATH);
}
