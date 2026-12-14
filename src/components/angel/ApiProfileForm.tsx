"use client";

import { useActionState } from "react";

import { saveApiProfile, type ProfileState } from "@/app/(app)/broker-hub/angel-api/actions";
import type { AngelAccountDetail } from "@/server/data/angelApi";

const field = "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink focus:border-brand-blue focus:outline-none";
const label = "mb-1 block text-xs font-medium text-muted";

/** Family Admin: the SmartAPI app details for one account. Keys and secrets are never entered here. */
export function ApiProfileForm({ account }: { account: AngelAccountDetail }) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveApiProfile, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="brokerAccountId" value={account.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor={`app-${account.id}`}>SmartAPI app name</label>
          <input id={`app-${account.id}`} name="appName" defaultValue={account.appName} className={field} placeholder="As shown on smartapi.angelone.in" />
        </div>
        <div>
          <label className={label} htmlFor={`bip-${account.id}`}>Backup static IP (optional)</label>
          <input id={`bip-${account.id}`} name="backupStaticIp" defaultValue={account.backupStaticIp} className={field} inputMode="decimal" />
        </div>
        <div>
          <label className={label} htmlFor={`red-${account.id}`}>Redirect URL</label>
          <input id={`red-${account.id}`} name="redirectUrl" defaultValue={account.redirectUrl} className={field} placeholder="https://" />
        </div>
        <div>
          <label className={label} htmlFor={`post-${account.id}`}>Postback URL (optional)</label>
          <input id={`post-${account.id}`} name="postbackUrl" defaultValue={account.postbackUrl} className={field} placeholder="https://" />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="h-9 rounded-xl bg-brand-blue px-4 text-sm font-semibold text-white hover:bg-brand-royal disabled:opacity-50">
          {pending ? "Saving..." : "Save"}
        </button>
        {state.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state.error && <span role="alert" className="text-sm text-red-600">{state.error}</span>}
        <span className="text-xs text-muted">Never enter the API key, secret, MPIN or TOTP here.</span>
      </div>
    </form>
  );
}
