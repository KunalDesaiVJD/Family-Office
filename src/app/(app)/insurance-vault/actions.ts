"use server";

import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

export interface PremiumPaidState {
  ok?: string;
  error?: string;
}

/** Records a premium payment: moves the next due date on by one year and writes the audit log. */
export async function markPremiumPaid(_prev: PremiumPaidState, form: FormData): Promise<PremiumPaidState> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const id = String(form.get("policy") ?? "");
  const paidText = String(form.get("paidOn") ?? "");
  const policy = await db.insurancePolicy.findFirst({ where: { id, tenantId: tenant.id } });
  if (!policy) return { error: "Policy not found." };
  const paidOn = new Date(`${paidText}T00:00:00Z`);
  if (Number.isNaN(paidOn.getTime())) return { error: "Enter the date you paid." };
  if (paidOn.getTime() > Date.now() + 86_400_000) return { error: "The payment date cannot be in the future." };

  const base = policy.premiumDueDate ?? paidOn;
  const next = new Date(base);
  next.setUTCFullYear(next.getUTCFullYear() + 1);
  await db.insurancePolicy.update({ where: { id }, data: { premiumDueDate: next, status: "ACTIVE" } });
  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "INSURANCE_PREMIUM_PAID",
    entity: `InsurancePolicy · ${policy.policyNo} · ${policy.id}`,
    detail: `Paid ${paidText}, premium ${policy.annualPremium.toString()}, next due ${next.toISOString().slice(0, 10)}`,
  });
  revalidatePath("/insurance-vault");
  revalidatePath("/dashboard");
  return { ok: `Recorded. Next premium due ${next.toISOString().slice(0, 10)}.` };
}
