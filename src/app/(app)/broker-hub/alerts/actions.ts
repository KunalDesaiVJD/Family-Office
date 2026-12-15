"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { alertProblem, describeAlert, type AlertCondition } from "@/lib/market/priceAlerts";
import { getSession, requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

const PATH = "/broker-hub/alerts";
const MAX_ACTIVE = 100;

export interface AlertFormState {
  ok?: string;
  error?: string;
}

const display = (symbol: string) => symbol.replace(/-(EQ|BE|BZ|SM|ST)$/, "");

export async function createAlert(_prev: AlertFormState, form: FormData): Promise<AlertFormState> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const exchange = String(form.get("exchange") ?? "");
  const token = String(form.get("token") ?? "");
  const condition = String(form.get("condition") ?? "") as AlertCondition;
  const price = Number(String(form.get("price") ?? "").replace(/,/g, ""));
  const note = String(form.get("note") ?? "").trim().slice(0, 120);
  if (condition !== "ABOVE" && condition !== "BELOW") return { error: "Choose above or below." };

  const inst = await db.brokerInstrument.findFirst({ where: { exchange, token } });
  if (!inst) return { error: "Choose a symbol from the list." };
  const quote = await db.liveQuote.findFirst({ where: { exchange, token }, select: { ltp: true } });
  const problem = alertProblem(price, quote ? Number(quote.ltp) : null);
  if (problem) return { error: problem };
  const active = await db.priceAlert.count({ where: { userId: user.id, status: "ACTIVE" } });
  if (active >= MAX_ACTIVE) return { error: `You can keep up to ${MAX_ACTIVE} active alerts.` };

  const alert = await db.priceAlert.create({
    data: { tenantId: tenant.id, userId: user.id, exchange, token, symbol: inst.symbol, name: inst.name, condition, price: new Prisma.Decimal(price), note },
  });
  const text = describeAlert(display(inst.symbol), condition, price);
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "PRICE_ALERT_CREATED", entity: `Alert · ${inst.symbol} · ${alert.id}`, detail: text });
  revalidatePath(PATH);
  return { ok: `Alert set: ${text}. The office PC checks it every second.` };
}

export async function cancelAlert(id: string): Promise<void> {
  const { user, tenant } = await requireSession();
  const res = await getDb().priceAlert.updateMany({ where: { id, tenantId: tenant.id, userId: user.id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
  if (res.count) await appendAudit(getDb(), { tenantId: tenant.id, actor: user.email, action: "PRICE_ALERT_CANCELLED", entity: `Alert · ${id}` });
  revalidatePath(PATH);
}

export interface TriggeredAlert {
  id: string;
  text: string;
  price: number | null;
  at: string | null;
  note: string;
}

/** Triggered alerts this user has not seen yet (for the pop-up). */
export async function unseenAlerts(): Promise<TriggeredAlert[]> {
  const session = await getSession();
  if (!session) return [];
  const rows = await getDb().priceAlert.findMany({
    where: { tenantId: session.tenant.id, userId: session.user.id, status: "TRIGGERED", seenAt: null },
    orderBy: { triggeredAt: "desc" },
    take: 5,
  });
  return rows.map((a) => ({
    id: a.id,
    text: describeAlert(display(a.symbol), a.condition, Number(a.price)),
    price: a.triggeredPrice === null ? null : Number(a.triggeredPrice),
    at: a.triggeredAt?.toISOString() ?? null,
    note: a.note,
  }));
}

export async function markAlertsSeen(ids: string[]): Promise<void> {
  const session = await getSession();
  if (!session || ids.length === 0) return;
  await getDb().priceAlert.updateMany({ where: { id: { in: ids.slice(0, 50) }, userId: session.user.id, seenAt: null }, data: { seenAt: new Date() } });
}

/** The last price the office PC saved for a symbol (null before the first tick). */
export async function lastPrice(exchange: string, token: string): Promise<number | null> {
  await requireSession();
  const q = await getDb().liveQuote.findFirst({ where: { exchange, token }, select: { ltp: true } });
  return q && Number(q.ltp) > 0 ? Number(q.ltp) : null;
}
