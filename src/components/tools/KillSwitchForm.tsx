"use client";

import { useActionState } from "react";

import { engageKillSwitch, type HaltState } from "@/app/(app)/broker-hub/kill-switch/actions";
import type { ToolAccount } from "@/server/data/tradingTools";
import { fieldCls, labelCls } from "./InstrumentPicker";

export function KillSwitchForm({ accounts }: { accounts: ToolAccount[] }) {
  const [state, action, pending] = useActionState<HaltState, FormData>(engageKillSwitch, {});
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="ks-scope">Stop trading for</label>
          <select id="ks-scope" name="scope" className={fieldCls} defaultValue="ALL">
            <option value="ALL">Every family account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="ks-reason">Reason</label>
          <input id="ks-reason" name="reason" className={fieldCls} placeholder="e.g. Daily loss limit reached" maxLength={200} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" name="cancelOpen" defaultChecked /> Also cancel orders already open at Angel
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm">
        <span className="text-red-700">New orders and GTTs are refused until the Family Admin switches trading back on. Holdings and positions are not touched.</span>
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center rounded-lg bg-red-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50">
          {pending ? "Stopping..." : "Stop trading now"}
        </button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
