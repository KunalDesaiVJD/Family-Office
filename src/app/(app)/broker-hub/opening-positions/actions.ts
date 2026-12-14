"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { parseOpeningLines } from "@/lib/portfolio/openingPositions";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

const PATH = "/broker-hub/opening-positions";

export interface OpeningFormState {
  ok?: string;
  error?: string;
}

function dateFrom(text: string): Date | null {
  const d = new Date(`${text}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function accountFor(id: string, tenantId: string) {
  return getDb().brokerAccount.findFirst({ where: { id, tenantId } });
}

/**
 * Add opening lots for one account. Each line is
 * SYMBOL, QUANTITY, COST PER UNIT, ACQUIRED ON (yyyy-mm-dd) [, ISIN].
 */
export async function addOpeningPositions(_prev: OpeningFormState, form: FormData): Promise<OpeningFormState> {
  const { user, tenant } = await requireSession();
  const account = await accountFor(String(form.get("account") ?? ""), tenant.id);
  if (!account) return { error: "Choose an account." };
  const asOfDate = dateFrom(String(form.get("asOfDate") ?? ""));
  if (!asOfDate) return { error: "Enter the as-of date (the day before the portal takes over)." };

  const parsed = parseOpeningLines(String(form.get("lines") ?? ""), asOfDate);
  if (parsed.errors.length) return { error: parsed.errors.slice(0, 5).join(" ") };
  if (parsed.lots.length === 0) return { error: "Enter at least one line." };

  const db = getDb();
  await db.openingPosition.createMany({
    data: parsed.lots.map((l) => ({
      tenantId: tenant.id,
      brokerAccountId: account.id,
      symbol: l.symbol,
      isin: l.isin,
      quantity: new Prisma.Decimal(l.quantity),
      costPerUnit: new Prisma.Decimal(l.costPerUnit),
      acquiredOn: l.acquiredOn,
      asOfDate,
      enteredById: user.id,
    })),
  });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "OPENING_POSITIONS_ADDED",
    entity: `BrokerAccount · ${account.clientCode} · ${parsed.lots.length} lot(s)`,
  });
  revalidatePath(PATH);
  return { ok: `${parsed.lots.length} lot(s) added as drafts for ${account.clientCode}.` };
}

/** Start an account's opening positions from its last Angel holdings sync (Angel's average price, one lot each). */
export async function startFromAngelHoldings(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const account = await accountFor(String(form.get("account") ?? ""), tenant.id);
  if (!account) return;
  const db = getDb();
  const existing = await db.openingPosition.count({ where: { tenantId: tenant.id, brokerAccountId: account.id } });
  if (existing > 0) return;
  const latest = await db.holdingSnapshot.findFirst({ where: { brokerAccountId: account.id }, orderBy: { asOf: "desc" }, select: { asOf: true } });
  if (!latest) return;
  const holdings = await db.holdingSnapshot.findMany({
    where: { brokerAccountId: account.id, asOf: latest.asOf },
    include: { instrument: { select: { symbol: true, isin: true } } },
  });
  const asOfDate = new Date(`${latest.asOf.toISOString().slice(0, 10)}T00:00:00Z`);
  await db.openingPosition.createMany({
    data: holdings
      .filter((h) => Number(h.quantity) > 0)
      .map((h) => ({
        tenantId: tenant.id,
        brokerAccountId: account.id,
        symbol: h.instrument.symbol,
        isin: h.instrument.isin,
        quantity: h.quantity,
        costPerUnit: h.avgPrice,
        acquiredOn: asOfDate,
        asOfDate,
        enteredById: user.id,
      })),
  });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "OPENING_POSITIONS_FROM_ANGEL",
    entity: `BrokerAccount · ${account.clientCode} · ${holdings.length} holding(s)`,
  });
  revalidatePath(PATH);
}

/** Correct one draft lot. */
export async function updateOpeningPosition(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const row = await db.openingPosition.findFirst({ where: { id: String(form.get("id")), tenantId: tenant.id } });
  if (!row || row.status !== "DRAFT") return;
  const quantity = Number(form.get("quantity"));
  const cost = Number(form.get("costPerUnit"));
  const acquiredOn = dateFrom(String(form.get("acquiredOn") ?? ""));
  if (!(quantity > 0) || !(cost >= 0) || !acquiredOn || acquiredOn > row.asOfDate) return;
  await db.openingPosition.update({
    where: { id: row.id },
    data: { quantity: new Prisma.Decimal(quantity), costPerUnit: new Prisma.Decimal(cost), acquiredOn },
  });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "OPENING_POSITION_EDITED", entity: `OpeningPosition · ${row.symbol} · ${row.id}` });
  revalidatePath(PATH);
}

export async function deleteOpeningPosition(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const row = await db.openingPosition.findFirst({ where: { id: String(form.get("id")), tenantId: tenant.id } });
  if (!row || row.status !== "DRAFT") return;
  await db.openingPosition.delete({ where: { id: row.id } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "OPENING_POSITION_REMOVED", entity: `OpeningPosition · ${row.symbol} · ${row.id}` });
  revalidatePath(PATH);
}

/** Family Admin approves an account's drafts; approved lots feed FIFO and can no longer be edited. */
export async function approveOpeningPositions(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  if (user.role !== "family_admin") return;
  const db = getDb();
  const account = await accountFor(String(form.get("account") ?? ""), tenant.id);
  if (!account) return;
  const res = await db.openingPosition.updateMany({
    where: { tenantId: tenant.id, brokerAccountId: account.id, status: "DRAFT" },
    data: { status: "APPROVED", approvedById: user.id },
  });
  if (res.count > 0) {
    await appendAudit(db, {
      tenantId: tenant.id,
      actor: user.email,
      action: "OPENING_POSITIONS_APPROVED",
      entity: `BrokerAccount · ${account.clientCode} · ${res.count} lot(s)`,
    });
  }
  revalidatePath(PATH);
}
