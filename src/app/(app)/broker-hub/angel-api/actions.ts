"use server";

import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

export interface ProfileState {
  ok?: string;
  error?: string;
}

const clean = (v: FormDataEntryValue | null, max = 300) => String(v ?? "").trim().slice(0, max);
const IP = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** Family Admin only: save the SmartAPI app details Angel asks for. No keys or secrets are accepted here. */
export async function saveApiProfile(_prev: ProfileState, form: FormData): Promise<ProfileState> {
  const { user, tenant } = await requireSession();
  if (user.role !== "family_admin") return { error: "Only a Family Admin can change these details." };
  const brokerAccountId = clean(form.get("brokerAccountId"), 64);
  const account = await getDb().brokerAccount.findFirst({ where: { id: brokerAccountId, tenantId: tenant.id } });
  if (!account) return { error: "Account not found." };

  const data = {
    appName: clean(form.get("appName"), 100),
    redirectUrl: clean(form.get("redirectUrl")),
    postbackUrl: clean(form.get("postbackUrl")),
    backupStaticIp: clean(form.get("backupStaticIp"), 15),
    notes: clean(form.get("notes"), 500),
  };
  if (data.backupStaticIp && !IP.test(data.backupStaticIp)) return { error: "Backup static IP should look like 122.170.117.104." };
  for (const url of [data.redirectUrl, data.postbackUrl]) {
    if (url && !/^https?:\/\//i.test(url)) return { error: "URLs should start with https://" };
  }

  await getDb().brokerApiProfile.upsert({
    where: { brokerAccountId },
    update: data,
    create: { tenantId: tenant.id, brokerAccountId, ...data },
  });
  await appendAudit(getDb(), { tenantId: tenant.id, actor: user.email, action: "ANGEL_API_PROFILE_SAVED", entity: `Broker account · ${account.clientCode}` });
  revalidatePath("/broker-hub/angel-api");
  return { ok: "Saved." };
}
