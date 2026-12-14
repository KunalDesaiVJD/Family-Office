"use server";

import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { recordStatusChange } from "@/lib/trading/orderLog";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

const PATH = "/broker-hub/kill-switch";

export interface HaltState {
  ok?: string;
  error?: string;
}

/**
 * Switch trading off for one account or the whole family. Orders and GTTs not
 * yet sent are cancelled; with "cancel open" ticked, orders already open at
 * Angel are cancelled there too. Anyone signed in may stop trading; only the
 * Family Admin can switch it back on.
 */
export async function engageKillSwitch(_prev: HaltState, form: FormData): Promise<HaltState> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const scope = String(form.get("scope") ?? "ALL");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 200) || "Stopped from the portal";
  const cancelOpen = form.get("cancelOpen") === "on";
  let brokerAccountId: string | null = null;
  if (scope !== "ALL") {
    const account = await db.brokerAccount.findFirst({ where: { id: scope, tenantId: tenant.id } });
    if (!account) return { error: "Choose an account." };
    brokerAccountId = account.id;
  }
  await db.tradingHalt.create({ data: { tenantId: tenant.id, brokerAccountId, reason, haltedById: user.id } });

  const accountFilter = brokerAccountId ? { brokerAccountId } : {};
  const note = `Kill switch: ${reason}.`;
  const unsent = await db.order.findMany({ where: { tenantId: tenant.id, ...accountFilter, status: { in: ["PENDING_APPROVAL", "QUEUED"] } } });
  for (const o of unsent) {
    await recordStatusChange(db, o, "CANCELLED", "PORTAL", { statusReason: note }, { id: user.id, label: user.email });
  }
  let openCancelled = 0;
  if (cancelOpen) {
    const res = await db.order.updateMany({
      where: { tenantId: tenant.id, ...accountFilter, status: { in: ["PLACED", "PARTIALLY_FILLED"] }, cancelRequestedAt: null },
      data: { cancelRequestedAt: new Date(), statusReason: `${note} Cancellation sent to Angel.` },
    });
    openCancelled = res.count;
  }
  await db.gttRule.updateMany({ where: { tenantId: tenant.id, ...accountFilter, status: "PENDING_APPROVAL" }, data: { status: "CANCELLED", statusReason: note } });
  await db.gttRule.updateMany({ where: { tenantId: tenant.id, ...accountFilter, status: "QUEUED" }, data: { status: "CANCEL_REQUESTED", statusReason: note } });

  await appendAudit(db, {
    tenantId: tenant.id,
    actor: user.email,
    action: "KILL_SWITCH_ON",
    entity: brokerAccountId ? `Broker account · ${brokerAccountId}` : "Whole family",
    detail: `${reason}. ${unsent.length} unsent orders cancelled; ${openCancelled} open orders sent for cancellation.`,
  });
  revalidatePath(PATH);
  revalidatePath("/broker-hub/trade");
  return {
    ok: `Trading stopped${brokerAccountId ? " for this account" : " for the whole family"}. ${unsent.length} unsent order${unsent.length === 1 ? "" : "s"} cancelled${cancelOpen ? `; ${openCancelled} open at Angel being cancelled` : ""}. Active GTTs stay at Angel unless you cancel them on the GTT screen.`,
  };
}

export async function liftKillSwitch(form: FormData): Promise<void> {
  const { user, tenant } = await requireSession();
  if (user.role !== "family_admin") return;
  const halt = await getDb().tradingHalt.findFirst({ where: { id: String(form.get("haltId")), tenantId: tenant.id, liftedAt: null } });
  if (!halt) return;
  await getDb().tradingHalt.update({ where: { id: halt.id }, data: { liftedAt: new Date(), liftedById: user.id } });
  await appendAudit(getDb(), {
    tenantId: tenant.id,
    actor: user.email,
    action: "KILL_SWITCH_OFF",
    entity: halt.brokerAccountId ? `Broker account · ${halt.brokerAccountId}` : "Whole family",
  });
  revalidatePath(PATH);
}
