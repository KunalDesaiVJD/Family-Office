"use client";

import { useActionState, useEffect, useRef } from "react";

import { Button } from "@/components/ui";
import { addOpeningPositions, type OpeningFormState } from "@/app/(app)/broker-hub/opening-positions/actions";
import type { OpeningAccount } from "@/server/data/openingPositions";

const field = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand-blue focus:outline-none";
const labelCls = "mb-1 block text-xs font-medium text-muted";

export function OpeningPositionsForm({ accounts, defaultAsOf }: { accounts: OpeningAccount[]; defaultAsOf: string }) {
  const [state, action, pending] = useActionState<OpeningFormState, FormData>(addOpeningPositions, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  if (accounts.length === 0) return <p className="text-sm text-muted">Add a broker account first.</p>;

  return (
    <form ref={formRef} action={action} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label className={labelCls} htmlFor="op-account">Account</label>
          <select id="op-account" name="account" className={field} defaultValue={accounts[0].id}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="op-asof">As of (last day before the portal takes over)</label>
          <input id="op-asof" name="asOfDate" type="date" defaultValue={defaultAsOf} required className={field} />
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="op-lines">
          One lot per line: symbol, quantity, cost per unit, date bought, ISIN (optional). You can paste straight from Excel.
        </label>
        <textarea
          id="op-lines"
          name="lines"
          rows={6}
          required
          placeholder={"SBIN, 100, 512.50, 01/04/2023\nTCS, 10, 3450, 15/06/2021, INE467B01029"}
          className="w-full rounded-lg border border-line bg-white px-3 py-2 font-mono text-sm text-ink focus:border-brand-blue focus:outline-none"
        />
      </div>
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Add as drafts"}
        </Button>
        {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
        {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
      </div>
    </form>
  );
}
