"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import { createAlert, lastPrice, type AlertFormState } from "@/app/(app)/broker-hub/alerts/actions";
import { findInstruments } from "@/app/(app)/broker-hub/trade/actions";
import { Button } from "@/components/ui";
import { fieldClass, labelClass } from "@/components/ui/form";
import { alertProblem, type AlertCondition } from "@/lib/market/priceAlerts";
import type { InstrumentOption } from "@/server/data/trading";

export interface AlertPreset {
  instrument: InstrumentOption;
  ltp: number | null;
}

/** New alert: pick a symbol, above or below, and the level. Starts from the last price. */
export function AlertForm({ preset }: { preset: AlertPreset | null }) {
  const [state, action, pending] = useActionState<AlertFormState, FormData>(createAlert, {});
  const [inst, setInst] = useState<InstrumentOption | null>(preset?.instrument ?? null);
  const [ltp, setLtp] = useState<number | null>(preset?.ltp ?? null);
  const [condition, setCondition] = useState<AlertCondition>("ABOVE");
  const [price, setPrice] = useState(preset?.ltp ? String(Math.round(preset.ltp * 1.02 * 20) / 20) : "");
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<InstrumentOption[]>([]);
  const seq = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const found = query.trim().length >= 2 ? await findInstruments(query) : [];
      if (n === seq.current) setOptions(found);
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (state.ok) setPrice("");
  }, [state]);

  const level = Number(price.replace(/,/g, ""));
  const hint = price ? alertProblem(level, ltp) : null;
  const already = ltp && level > 0 ? (condition === "ABOVE" ? ltp >= level : ltp <= level) : false;
  const away = ltp && level > 0 ? ((level - ltp) / ltp) * 100 : null;

  return (
    <form ref={formRef} action={action} className="space-y-4">
      <input type="hidden" name="exchange" value={inst?.exchange ?? ""} />
      <input type="hidden" name="token" value={inst?.token ?? ""} />
      <input type="hidden" name="condition" value={condition} />

      <div className="relative">
        <label className={labelClass} htmlFor="alert-symbol">Symbol</label>
        {inst ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-raised px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{inst.symbol.replace(/-EQ$/, "")}</p>
              <p className="truncate text-xs text-muted">{inst.exchange}{ltp ? ` · last ${ltp.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : " · no price yet"}</p>
            </div>
            <button type="button" onClick={() => { setInst(null); setLtp(null); }} className="shrink-0 text-[13px] font-medium text-brand-blue">Change</button>
          </div>
        ) : (
          <>
            <input id="alert-symbol" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, e.g. RELIANCE" className={fieldClass} autoComplete="off" />
            {options.length > 0 && (
              <ul className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-line bg-card shadow-soft">
                {options.map((o) => (
                  <li key={`${o.exchange}-${o.token}`}>
                    <button
                      type="button"
                      onClick={async () => {
                        setInst(o);
                        setLtp(null);
                        setQuery("");
                        setOptions([]);
                        const last = await lastPrice(o.exchange, o.token);
                        setLtp(last);
                        if (last) setPrice(String(Math.round(last * 1.02 * 20) / 20));
                      }}
                      className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-raised"
                    >
                      <span className="truncate font-medium text-ink">{o.symbol}</span>
                      <span className="shrink-0 text-xs text-muted">{o.exchange}{o.expiry ? ` · ${o.expiry}` : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div>
        <span className={labelClass}>Alert me when the price is</span>
        <div className="grid grid-cols-2 gap-2">
          {(["ABOVE", "BELOW"] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={condition === c}
              onClick={() => setCondition(c)}
              className={`h-10 rounded-xl text-sm font-semibold ring-1 transition ${
                condition === c ? (c === "ABOVE" ? "bg-up/15 text-up ring-up/40" : "bg-down/15 text-down ring-down/40") : "text-muted ring-line hover:text-ink"
              }`}
            >
              {c === "ABOVE" ? "At or above" : "At or below"}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="alert-price">Price</label>
        <input id="alert-price" name="price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" className={`${fieldClass} tabular-nums`} required />
        <p className={`mt-1.5 text-xs ${hint ? "text-down" : already ? "text-warning" : "text-muted"}`}>
          {hint ??
            (already
              ? "The price is already past this level, so the alert will go off at once."
              : away !== null
                ? `${Math.abs(away).toFixed(2)}% ${away >= 0 ? "above" : "below"} the last price.`
                : "Alerts notify you on this portal; they never place an order.")}
        </p>
      </div>

      <div>
        <label className={labelClass} htmlFor="alert-note">Note (optional)</label>
        <input id="alert-note" name="note" maxLength={120} placeholder="e.g. review the stop-loss" className={fieldClass} />
      </div>

      {state.error && <p role="alert" className="text-sm text-down">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-up">{state.ok}</p>}

      <Button type="submit" size="md" disabled={!inst || !price || Boolean(hint) || pending} className="w-full">
        {pending ? "Saving" : "Set alert"}
      </Button>
    </form>
  );
}
