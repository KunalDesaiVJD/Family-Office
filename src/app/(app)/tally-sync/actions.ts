"use server";

import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

const PATH = "/tally-sync";

async function admin() {
  const ctx = await requireSession();
  if (ctx.user.role !== "family_admin") throw new Error("Only a family admin can change Tally postings.");
  return ctx;
}

/** Approve one queued voucher; the engine posts it to Tally on its next run. */
export async function approvePosting(form: FormData): Promise<void> {
  const { user, tenant } = await admin();
  const db = getDb();
  const p = await db.tallyPosting.findFirst({ where: { id: String(form.get("id")), tenantId: tenant.id, status: { in: ["PENDING", "FAILED", "REJECTED"] } } });
  if (!p) return;
  await db.tallyPosting.update({ where: { id: p.id }, data: { status: "APPROVED", approvedById: user.id, approvedAt: new Date(), error: null } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "TALLY_POSTING_APPROVED", entity: `TallyPosting · ${p.key}` });
  revalidatePath(PATH);
}

/** Keep a queued voucher out of Tally. */
export async function rejectPosting(form: FormData): Promise<void> {
  const { user, tenant } = await admin();
  const db = getDb();
  const p = await db.tallyPosting.findFirst({ where: { id: String(form.get("id")), tenantId: tenant.id, status: { in: ["PENDING", "APPROVED", "FAILED"] } } });
  if (!p) return;
  await db.tallyPosting.update({ where: { id: p.id }, data: { status: "REJECTED" } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "TALLY_POSTING_REJECTED", entity: `TallyPosting · ${p.key}` });
  revalidatePath(PATH);
}

/** Approve every pending trade, charge and fund voucher of one company. */
export async function approveAllPostings(form: FormData): Promise<void> {
  const { user, tenant } = await admin();
  const db = getDb();
  const companyId = String(form.get("companyId"));
  const res = await db.tallyPosting.updateMany({
    where: { tenantId: tenant.id, tallyCompanyId: companyId, status: "PENDING", kind: { in: ["TRADES", "CHARGES", "FUNDS_IN", "FUNDS_OUT"] } },
    data: { status: "APPROVED", approvedById: user.id, approvedAt: new Date() },
  });
  if (res.count) await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "TALLY_POSTINGS_APPROVED", entity: `TallyCompany · ${companyId} · ${res.count}` });
  revalidatePath(PATH);
}

/** Turn automatic posting on or off for one company (bonus and split always wait). */
export async function setAutoPost(form: FormData): Promise<void> {
  const { user, tenant } = await admin();
  const db = getDb();
  const companyId = String(form.get("companyId"));
  const on = String(form.get("on")) === "1";
  const company = await db.tallyCompany.findFirst({ where: { id: companyId, tenantId: tenant.id } });
  if (!company) return;
  await db.tallyCompany.update({ where: { id: company.id }, data: { autoPost: on } });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: on ? "TALLY_AUTOPOST_ON" : "TALLY_AUTOPOST_OFF", entity: `TallyCompany · ${company.companyName}` });
  revalidatePath(PATH);
}

/** Ledger names, bank ledger and first posting date for one company. */
export async function saveTallyLink(form: FormData): Promise<void> {
  const { user, tenant } = await admin();
  const db = getDb();
  const company = await db.tallyCompany.findFirst({ where: { id: String(form.get("companyId")), tenantId: tenant.id } });
  if (!company) return;
  const text = (k: string) => String(form.get(k) ?? "").trim();
  const postFrom = text("postFrom");
  await db.tallyCompany.update({
    where: { id: company.id },
    data: {
      brokerLedger: text("brokerLedger") || company.brokerLedger,
      investmentLedger: text("investmentLedger") || company.investmentLedger,
      chargesLedger: text("chargesLedger") || company.chargesLedger,
      bankLedger: text("bankLedger") || null,
      postFrom: /^\d{4}-\d{2}-\d{2}$/.test(postFrom) ? new Date(`${postFrom}T00:00:00Z`) : company.postFrom,
    },
  });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "TALLY_LINK_UPDATED", entity: `TallyCompany · ${company.companyName}` });
  revalidatePath(PATH);
}
