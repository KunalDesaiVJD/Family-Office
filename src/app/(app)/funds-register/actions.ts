"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { notifyLive } from "@api/live/notify";

import { appendAudit } from "@/lib/auditChain";
import { FUND_MODES, type FundMode } from "@/lib/funds/fundModes";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

const PATH = "/funds-register";

export interface FundFormState {
  ok?: string;
  error?: string;
}

/** Record a deposit into, or a withdrawal from, an Angel account. */
export async function reportFundTransfer(_prev: FundFormState, form: FormData): Promise<FundFormState> {
  const { user, tenant } = await requireSession();
  const db = getDb();

  const brokerAccountId = String(form.get("account") ?? "");
  const direction = String(form.get("direction") ?? "") === "PAY_OUT" ? "PAY_OUT" : "PAY_IN";
  const amount = Number(form.get("amount"));
  const dateText = String(form.get("transferDate") ?? "");
  const mode = String(form.get("mode") ?? "");
  const reference = String(form.get("reference") ?? "").trim() || null;
  const note = String(form.get("note") ?? "").trim() || null;

  const account = await db.brokerAccount.findFirst({ where: { id: brokerAccountId, tenantId: tenant.id } });
  if (!account) return { error: "Choose an account." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Enter an amount above zero." };
  if (Math.round(amount * 100) !== amount * 100) return { error: "Use at most two decimals for the amount." };
  const transferDate = new Date(`${dateText}T00:00:00Z`);
  if (Number.isNaN(transferDate.getTime())) return { error: "Enter the date the money moved." };
  if (transferDate.getTime() > Date.now() + 86_400_000) return { error: "The date cannot be in the future." };
  if (!FUND_MODES.includes(mode as FundMode)) return { error: "Choose how the money moved." };

  const created = await db.fundTransfer.create({
    data: {
      tenantId: tenant.id,
      brokerAccountId,
      direction,
      amount: new Prisma.Decimal(amount.toFixed(2)),
      transferDate,
      mode,
      reference,
      note,
      reportedById: user.id,
    },
  });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: direction === "PAY_IN" ? "FUNDS_DEPOSIT_REPORTED" : "FUNDS_WITHDRAWAL_REPORTED",
    entity: `FundTransfer · ${account.clientCode} · ${created.id}`,
  });
  await notifyLive(db, tenant.id, "funds");
  revalidatePath(PATH);
  return { ok: `${direction === "PAY_IN" ? "Deposit" : "Withdrawal"} of Rs ${amount.toLocaleString("en-IN")} recorded.` };
}

/** Remove an entry reported by mistake. Only the person who reported it, or a family admin, can. */
export async function deleteFundTransfer(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const entry = await db.fundTransfer.findFirst({ where: { id: String(form.get("id")), tenantId: tenant.id } });
  if (!entry || entry.status !== "REPORTED") return;
  if (entry.reportedById !== user.id && user.role !== "family_admin") return;
  await db.fundTransfer.delete({ where: { id: entry.id } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "FUNDS_ENTRY_REMOVED", entity: `FundTransfer · ${entry.id}` });
  await notifyLive(db, tenant.id, "funds");
  revalidatePath(PATH);
}
