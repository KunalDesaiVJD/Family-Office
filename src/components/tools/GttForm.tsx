"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui";
import { createGtt, type GttState } from "@/app/(app)/broker-hub/gtt/actions";
import { GTT_EXCHANGES } from "@/lib/trading/gttRules";
import type { InstrumentOption } from "@/server/data/trading";
import type { ToolAccount } from "@/server/data/tradingTools";
import { InstrumentPicker, fieldCls, labelCls } from "./InstrumentPicker";

export interface GttPreset {
  instrument: InstrumentOption;
  side?: "BUY" | "SELL";
  kind?: "SINGLE" | "OCO";
  accountId?: string;
  quantity?: number;
  /** Trigger for a single GTT, or the target leg of an OCO. */
  target?: number;
  stop?: number;
}

const r2 = (v: number | undefined) => (v && Number.isFinite(v) ? v.toFixed(2) : undefined);

function PriceInputs({ prefix, title, help, trigger }: { prefix: string; title: string; help: string; trigger?: number }) {
  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="px-1 text-xs font-semibold text-ink">{title}</legend>
      <p className="mb-2 text-xs text-muted">{help}</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls} htmlFor={`${prefix}Trigger`}>Trigger price</label>
          <input id={`${prefix}Trigger`} name={`${prefix ? `${prefix}Trigger` : "trigger"}`} defaultValue={r2(trigger)} className={fieldCls} inputMode="decimal" />
        </div>
        <div>
          <label className={labelCls} htmlFor={`${prefix}Limit`}>Limit price</label>
          <input id={`${prefix}Limit`} name={`${prefix ? `${prefix}Limit` : "limit"}`} defaultValue={r2(trigger)} className={fieldCls} inputMode="decimal" />
        </div>
      </div>
    </fieldset>
  );
}

export function GttForm({ accounts, preset }: { accounts: ToolAccount[]; preset?: GttPreset }) {
  const [state, action, pending] = useActionState<GttState, FormData>(createGtt, {});
  const [instrument, setInstrument] = useState<InstrumentOption | null>(preset?.instrument ?? null);
  const [side, setSide] = useState<"BUY" | "SELL">(preset?.side ?? "SELL");
  const [kind, setKind] = useState<"SINGLE" | "OCO">(preset?.kind ?? "OCO");

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="gtt-account">Account</label>
          <select id="gtt-account" name="account" defaultValue={preset?.accountId} className={fieldCls}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        <div>
          <span className={labelCls}>Share (NSE or BSE)</span>
          <InstrumentPicker value={instrument} onChange={setInstrument} exchanges={GTT_EXCHANGES} />
          <input type="hidden" name="exchange" value={instrument?.exchange ?? ""} />
          <input type="hidden" name="token" value={instrument?.token ?? ""} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <span className={labelCls}>Side</span>
          <div className="grid grid-cols-2 gap-2">
            {(["BUY", "SELL"] as const).map((s) => (
              <button key={s} type="button" onClick={() => setSide(s)} className={`h-10 rounded-lg border text-sm font-semibold ${side === s ? (s === "BUY" ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-red-400 bg-red-50 text-red-600") : "border-line text-muted"}`}>
                {s === "BUY" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <input type="hidden" name="side" value={side} />
        </div>
        <div>
          <span className={labelCls}>Type</span>
          <div className="grid grid-cols-2 gap-2">
            {([["SINGLE", "Single"], ["OCO", "Target + SL"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`h-10 rounded-lg border text-sm font-semibold ${kind === k ? "border-brand-blue bg-blue-50 text-brand-blue" : "border-line text-muted"}`}>
                {l}
              </button>
            ))}
          </div>
          <input type="hidden" name="kind" value={kind} />
        </div>
        <div>
          <label className={labelCls} htmlFor="gtt-qty">Quantity</label>
          <input id="gtt-qty" name="quantity" defaultValue={preset?.quantity || undefined} className={fieldCls} inputMode="numeric" />
        </div>
      </div>

      {kind === "SINGLE" ? (
        <PriceInputs prefix="" trigger={preset?.target ?? preset?.stop} title="Trigger" help="When the price touches the trigger, Angel places a limit order at the limit price." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <PriceInputs prefix="target" trigger={preset?.target} title="Target" help={side === "SELL" ? "Above today's price: books the profit." : "Below today's price: buys back cheaper."} />
          <PriceInputs prefix="stop" trigger={preset?.stop} title="Stop-loss" help={side === "SELL" ? "Below today's price: limits the loss." : "Above today's price: limits the loss on a short."} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm">
        <span className="text-muted">Delivery product, valid for one year at Angel. The order it places is a limit order.</span>
        <Button type="submit" disabled={pending || !instrument}>{pending ? "Saving..." : "Create GTT"}</Button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
