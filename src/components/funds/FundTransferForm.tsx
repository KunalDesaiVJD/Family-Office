"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "@/components/ui";
import { FUND_MODES } from "@/lib/funds/fundModes";
import { reportFundTransfer, type FundFormState } from "@/app/(app)/funds-register/actions";

import { fieldClass as field, labelClass as labelCls } from "@/components/ui/form";

export interface FundAccountOption {
  id: string;
  label: string;
}

export interface FundFormDefaults {
  account?: string;
  direction?: "PAY_IN" | "PAY_OUT";
  amount?: number;
}

export function FundTransferForm({
  accounts,
  defaults = {},
  onSaved,
  stacked = false,
}: {
  accounts: FundAccountOption[];
  defaults?: FundFormDefaults;
  onSaved?: () => void;
  /** One field per row, for a side panel. */
  stacked?: boolean;
}) {
  const [state, action, pending] = useActionState<FundFormState, FormData>(reportFundTransfer, {});
  const formRef = useRef<HTMLFormElement>(null);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      onSaved?.();
    }
  }, [state, onSaved]);

  if (accounts.length === 0) return <p className="text-sm text-muted">Add an Angel account first.</p>;

  return (
    <form ref={formRef} action={action} className={stacked ? "grid gap-4" : "grid gap-4 md:grid-cols-3"}>
      <div>
        <label className={labelCls} htmlFor="ft-account">Account</label>
        <select id="ft-account" name="account" className={field} defaultValue={defaults.account ?? accounts[0].id}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="ft-direction">Type</label>
        <select id="ft-direction" name="direction" className={field} defaultValue={defaults.direction ?? "PAY_IN"}>
          <option value="PAY_IN">Added to Angel (deposit)</option>
          <option value="PAY_OUT">Withdrawn from Angel</option>
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="ft-amount">Amount (Rs)</label>
        <input id="ft-amount" name="amount" type="number" min="0.01" step="0.01" required className={field} defaultValue={defaults.amount ? defaults.amount.toFixed(2) : undefined} />
      </div>
      <div>
        <label className={labelCls} htmlFor="ft-date">Date the money moved</label>
        <input id="ft-date" name="transferDate" type="date" max={today} defaultValue={today} required className={field} />
      </div>
      <div>
        <label className={labelCls} htmlFor="ft-mode">Mode</label>
        <select id="ft-mode" name="mode" className={field} defaultValue="NEFT">
          {FUND_MODES.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="ft-ref">Reference (UTR or note number)</label>
        <input id="ft-ref" name="reference" maxLength={60} className={field} />
      </div>
      <div className={stacked ? "" : "md:col-span-2"}>
        <label className={labelCls} htmlFor="ft-note">Note</label>
        <input id="ft-note" name="note" maxLength={200} className={field} />
      </div>
      <div className="flex items-end gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Record entry"}
        </Button>
      </div>
      {state.error && <p role="alert" className="md:col-span-3 text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="md:col-span-3 text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
