"use client";

import { useMemo, useState } from "react";

import { formatNumber } from "@/lib/format";
import { simulateSale, type HarvestPlan } from "@/lib/tax/harvest";
import { Section, Stat, fieldCls, money, signed, toneOf } from "./ui";

/** Try any sale: holding, quantity, price and date, against that member's tax so far. */
export function WhatIf({ plan, names }: { plan: HarvestPlan; names: Map<string, string> }) {
  const positions = useMemo(
    () =>
      plan.positions
        .filter((p) => p.lots.length > 0)
        .sort((a, b) => (names.get(a.taxpayer) ?? "").localeCompare(names.get(b.taxpayer) ?? "") || a.symbol.localeCompare(b.symbol) || a.account.localeCompare(b.account)),
    [plan, names],
  );
  const [key, setKey] = useState(positions[0]?.key ?? "");
  const pos = positions.find((p) => p.key === key);
  const held = pos ? pos.lots.reduce((s, l) => s + l.quantity, 0) : 0;
  const [q, setQ] = useState<number | null>(null);
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(plan.asOf);
  const tp = plan.taxpayers.find((t) => t.key === pos?.taxpayer);
  const qty = Math.min(held, Math.max(1, q ?? held));
  const sim =
    pos && tp && held > 0
      ? simulateSale(tp.start, pos, qty, Number(price) > 0 ? Number(price) : pos.price, date || plan.asOf, { ...plan.rules, surcharge: tp.surcharge })
      : null;

  if (positions.length === 0) return null;
  const change = sim ? sim.taxChange : 0;

  return (
    <Section title="What if I sell…" sub="Any holding, quantity, price and date. Shares go out oldest first.">
      <div className="space-y-4 px-5 pb-5 sm:px-6">
        <label className="block text-[12px] text-muted">
          Holding
          <select
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setQ(null);
              setPrice("");
            }}
            className={`${fieldCls} mt-1`}
          >
            {positions.map((p) => (
              <option key={p.key} value={p.key}>
                {p.symbol} · {p.account}
              </option>
            ))}
          </select>
        </label>

        <div>
          <div className="flex items-center justify-between text-[12px] text-muted">
            <span>Quantity</span>
            <span className="tabular-nums">{formatNumber(qty)} of {formatNumber(held)}</span>
          </div>
          <input
            type="range"
            min={1}
            max={Math.max(1, held)}
            value={qty}
            onChange={(e) => setQ(Number(e.target.value))}
            aria-label="Quantity to sell"
            className="mt-2 w-full accent-emerald-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] text-muted">
            Price (₹)
            <input type="number" inputMode="decimal" min={0} step="0.05" value={price} placeholder={pos ? pos.price.toFixed(2) : ""} onChange={(e) => setPrice(e.target.value)} className={`${fieldCls} mt-1`} />
          </label>
          <label className="block text-[12px] text-muted">
            Sale date
            <input type="date" value={date} min={plan.asOf} max={plan.fyEnd} onChange={(e) => setDate(e.target.value)} className={`${fieldCls} mt-1`} />
          </label>
        </div>

        {sim && tp && (
          <div className="rounded-2xl bg-raised/70 p-4">
            <div className="text-[12px] text-muted">{names.get(tp.key)}&apos;s tax for the year</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
              <span className="whitespace-nowrap text-xl font-semibold text-ink">{money(sim.before.tax)}</span>
              <span className="text-muted">→</span>
              <span className={`whitespace-nowrap text-xl font-semibold ${change < -0.5 ? "text-up" : change > 0.5 ? "text-down" : "text-ink"}`}>{money(sim.after.tax)}</span>
              <span className={`whitespace-nowrap text-[13px] font-semibold ${toneOf(-change)}`}>
                {change < -0.5 ? `saves ${money(-change)}` : change > 0.5 ? `adds ${money(change)}` : "no change"}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Short-term gain" value={signed(sim.stGain)} tone={toneOf(sim.stGain)} />
              <Stat label="Long-term gain" value={signed(sim.ltGain)} tone={toneOf(sim.ltGain)} />
              <Stat label="Charges" value={money(sim.charges)} />
              <Stat label="Money in" value={money(sim.proceeds)} />
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}
