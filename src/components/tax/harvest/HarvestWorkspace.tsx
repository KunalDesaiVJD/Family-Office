"use client";

import { useMemo, useState, useTransition } from "react";

import { Button, SidePanel } from "@/components/ui";
import { cancelBuyback, sendBuyback, startHarvest, type HarvestActionResult } from "@/app/(app)/tax-centre/harvesting/actions";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import type { HarvestPlan, Suggestion, TaxpayerPlan } from "@/lib/tax/harvest";
import type { AccountSource, BuybackBasketView, HarvestSettings } from "@/server/data/harvest";
import { Deadlines, LotsExplorer, MemberDetail, Notes } from "./HarvestDetails";
import { WhatIf } from "./HarvestWhatIf";
import { ExemptionBar, Pill, Section, Stat, money, signed } from "./ui";

interface Props {
  plan: HarvestPlan;
  buybacks: BuybackBasketView[];
  sources: AccountSource[];
  settings: HarvestSettings;
  query: Record<string, string>;
  financialYear: string;
}

function Banner({ result }: { result: HarvestActionResult }) {
  if (!result.ok && !result.error) return null;
  return (
    <p role={result.ok ? "status" : "alert"} className={`rounded-2xl px-5 py-3 text-sm ${result.ok ? "bg-emerald-500/15 text-up" : "bg-red-500/15 text-down"}`}>
      {result.ok ?? result.error}
    </p>
  );
}

export function HarvestWorkspace({ plan, buybacks, sources, settings, query, financialYear }: Props) {
  const all = useMemo(() => plan.taxpayers.flatMap((t) => t.suggestions), [plan]);
  const names = useMemo(() => new Map(plan.taxpayers.map((t) => [t.key, t.name])), [plan]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(all.filter((s) => !s.noOrders).map((s) => s.positionKey)));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [result, setResult] = useState<HarvestActionResult>({});
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onlyMember, setOnlyMember] = useState("all");

  const qtyOf = (s: Suggestion) => Number(qty[s.positionKey] ?? s.quantity);
  const sendable = all.filter((s) => !s.noOrders);
  const chosen = sendable.filter((s) => ticked.has(s.positionKey));
  const chosenValue = chosen.reduce((sum, s) => sum + qtyOf(s) * s.price, 0);
  const chosenBenefit = chosen.reduce((sum, s) => sum + s.netBenefit, 0);
  const daysLeft = Math.max(0, Math.round((Date.parse(`${plan.fyEnd}T00:00:00Z`) - Date.parse(`${plan.asOf}T00:00:00Z`)) / 86_400_000));
  const exportHref = `/tax-centre/harvesting/export?${new URLSearchParams(query).toString()}`;
  const t = plan.totals;
  const saving = t.before - t.after;
  const member = plan.taxpayers.find((x) => x.key === open) ?? null;

  const toggle = (k: string) =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const submit = () => {
    if (chosen.length === 0) return;
    if (!window.confirm(`Send ${chosen.length} limit sell order${chosen.length > 1 ? "s" : ""} worth about ${money(chosenValue)} to Angel now? The buy-back opens at 9:15 AM on the next trading day.`)) return;
    start(async () => setResult(await startHarvest(chosen.map((s) => ({ positionKey: s.positionKey, quantity: qtyOf(s) })), query)));
  };

  const actions = all.filter((s) => onlyMember === "all" || s.taxpayer === onlyMember);
  const grouped = plan.taxpayers.map((tp) => ({ tp, items: actions.filter((s) => s.taxpayer === tp.key) })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-brand-blue">Tax Centre · {financialYear}</div>
          <h1 className="mt-1 text-display-sm font-semibold text-ink">Tax harvesting</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Sell today, buy back on the next trading day: set losses against gains and use each member&apos;s ₹1,25,000 LTCG exemption.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSettingsOpen(true)}>Settings</Button>
          <Button variant="outline" href={exportHref} download>Download plan</Button>
        </div>
      </div>

      {/* Family summary */}
      <section className="overflow-hidden rounded-2xl bg-card shadow-card">
        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <Stat size="xl" label="Family tax now" value={money(t.before)} sub="On gains booked this year" />
            <Stat size="xl" label="After the plan" value={money(t.after)} sub={`${plan.taxpayers.length} members, each a separate PAN`} />
            <Stat size="xl" label="You save" value={money(Math.max(0, t.netBenefit))} tone="text-up" sub={`Tax ${money(saving)} + future ${money(t.futureTaxAvoided)} − charges ${money(t.charges)}`} />
          </div>
          <div className="grid grid-cols-2 gap-4 rounded-2xl bg-raised p-4">
            <Stat label="Actions ready" value={`${sendable.length}`} sub={all.length - sendable.length > 0 ? `${all.length - sendable.length} more are plan only` : "All can be sent"} />
            <Stat label="Days to 31 March" value={`${daysLeft}`} sub={`Tax year ends ${formatDate(plan.fyEnd)}`} />
            <Stat label="Future tax avoided" value={money(t.futureTaxAvoided)} tone="text-up" sub="Cost reset by the exemption" />
            <Stat label="Round-trip charges" value={money(t.charges)} sub="Brokerage, STT, stamp, DP" />
          </div>
        </div>
      </section>

      <Banner result={result} />

      {buybacks.length > 0 && (
        <Section title="Buy-backs waiting" sub="Each buys exactly what was sold, at the latest price, from 9:15 AM on the next trading day.">
          <div className="space-y-3 px-5 pb-5 sm:px-6">
            {buybacks.map((b) => (
              <div key={b.id} className="rounded-xl bg-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-ink">{b.name}</div>
                    <div className="text-xs text-muted">{b.ready ? "Ready to send" : `Opens ${b.notBefore ? formatDateTime(b.notBefore) : "next trading day"}`} · {b.legs.map((l) => `${l.symbol} ${formatNumber(l.sold)}/${formatNumber(l.quantity)}`).join(" · ")}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" disabled={pending} onClick={() => start(async () => setResult(await cancelBuyback(b.id)))}>Drop</Button>
                    <Button disabled={pending || !b.ready} onClick={() => start(async () => setResult(await sendBuyback(b.id)))}>Buy back now</Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Action plan */}
        <Section
          title="Action plan"
          sub="Tick, adjust the quantity if you like, then send. Shares go out oldest first (FIFO), as the depository does."
          action={
            <select aria-label="Member" value={onlyMember} onChange={(e) => setOnlyMember(e.target.value)} className="h-9 rounded-xl border border-line bg-raised px-3 text-sm text-ink">
              <option value="all">All members</option>
              {plan.taxpayers.map((x) => (
                <option key={x.key} value={x.key}>{x.name}</option>
              ))}
            </select>
          }
        >
          {grouped.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted">Nothing worth doing right now: the tax saved would not beat the charges. Check again after big price moves, and before 31 March.</p>
          ) : (
            <div className="space-y-5 px-3 pb-3 sm:px-4">
              {grouped.map(({ tp, items }) => (
                <div key={tp.key}>
                  <button type="button" onClick={() => setOpen(tp.key)} className="flex w-full items-center justify-between gap-3 px-2 py-1 text-left">
                    <span className="font-semibold text-ink">{tp.name}</span>
                    <span className="whitespace-nowrap text-[13px] tabular-nums text-muted">tax {money(tp.before.tax)} → <span className="text-ink">{money(tp.after.tax)}</span></span>
                  </button>
                  <ul className="mt-2 space-y-2">
                    {items.map((s) => (
                      <ActionRow key={s.positionKey} s={s} ticked={ticked.has(s.positionKey)} toggle={toggle} qty={qty[s.positionKey] ?? String(s.quantity)} setQty={(v) => setQty((q) => ({ ...q, [s.positionKey]: v }))} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-line bg-card/95 px-5 py-4 backdrop-blur sm:px-6">
            <div className="text-sm tabular-nums text-muted">
              <span className="font-semibold text-ink">{chosen.length}</span> ticked · sell value <span className="text-ink">{money(chosenValue)}</span> · benefit <span className="font-semibold text-up">{money(chosenBenefit)}</span>
            </div>
            <button
              type="button"
              onClick={submit}
              disabled={pending || chosen.length === 0}
              className="h-11 rounded-xl bg-emerald-500 px-5 text-sm font-semibold text-white shadow-soft transition hover:bg-emerald-600 disabled:opacity-40"
            >
              {pending ? "Sending…" : "Sell today · buy back tomorrow"}
            </button>
          </div>
        </Section>

        {/* Members */}
        <div className="min-w-0 xl:sticky xl:top-20 xl:self-start">
        <Section title="Members" sub="Tap a member for holdings, inputs and details.">
          <ul className="space-y-2 px-3 pb-3 sm:px-4">
            {plan.taxpayers.map((tp) => (
              <MemberCard key={tp.key} tp={tp} onOpen={() => setOpen(tp.key)} exemption={plan.rules.ltExemption} />
            ))}
          </ul>
        </Section>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <WhatIf plan={plan} names={names} />
        <Deadlines plan={plan} names={names} daysLeft={daysLeft} />
      </div>

      <LotsExplorer plan={plan} names={names} />
      <Notes plan={plan} sources={sources} />

      <SidePanel open={Boolean(member)} onClose={() => setOpen(null)} title={member?.name ?? ""} description={member?.realisedNote}>
        {member && <MemberDetail tp={member} plan={plan} />}
      </SidePanel>

      <SidePanel open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Plan settings" description="Applies to every member without their own surcharge.">
        <form method="get" className="space-y-4">
          <label className="block text-[13px] text-muted">
            Surcharge band
            <select name="surcharge" defaultValue={String(settings.surcharge)} className="mt-1 h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm text-ink">
              <option value="0">None (income up to ₹50 lakh)</option>
              <option value="0.1">10% (₹50 lakh to ₹1 crore)</option>
              <option value="0.15">15% (above ₹1 crore, the cap)</option>
            </select>
          </label>
          <label className="block text-[13px] text-muted">
            Smallest benefit worth a trade (₹)
            <input name="min" type="number" min={0} step={100} defaultValue={settings.minBenefit} className="mt-1 h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm text-ink" />
          </label>
          <label className="block text-[13px] text-muted">
            Gain harvesting
            <select name="exemption" defaultValue={settings.useExemption ? "on" : "off"} className="mt-1 h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm text-ink">
              <option value="on">Also use the ₹1,25,000 LTCG exemption</option>
              <option value="off">Only book losses</option>
            </select>
          </label>
          <button type="submit" className="h-11 w-full rounded-xl bg-brand-blue text-sm font-semibold text-white">Work out the plan again</button>
        </form>
      </SidePanel>
    </div>
  );
}

function ActionRow({ s, ticked, toggle, qty, setQty }: { s: Suggestion; ticked: boolean; toggle: (k: string) => void; qty: string; setQty: (v: string) => void }) {
  const loss = s.kind === "BOOK_LOSS";
  const gain = s.stGain + s.ltGain;
  const why = loss
    ? `Books a loss of ${money(-gain)}${s.taxSaved > 0 ? `, saves ${money(s.taxSaved)} tax this year` : ""}`
    : `Books ${money(s.ltGain)} long-term gain tax-free, avoids ${money(s.futureTaxAvoided)} later`;
  return (
    <li className={`rounded-xl border p-3 transition sm:p-4 ${ticked && !s.noOrders ? "border-brand-blue/50 bg-brand-blue/[0.06]" : "border-line bg-raised/60"}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 shrink-0 accent-emerald-500"
          aria-label={`Include ${s.symbol}`}
          disabled={Boolean(s.noOrders)}
          checked={ticked && !s.noOrders}
          onChange={() => toggle(s.positionKey)}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold text-ink">{s.symbol}</span>
            <Pill tone={loss ? "amber" : "up"}>{loss ? "Book loss" : "Use exemption"}</Pill>
            {s.noOrders && <Pill>Plan only</Pill>}
            <span className="truncate text-[12px] text-muted">{s.account}</span>
          </div>
          <div className="mt-1 text-[13px] text-muted">{why}</div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] tabular-nums text-muted">
            <label className="flex items-center gap-2">
              Sell
              <input
                type="number"
                min={1}
                step={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                aria-label={`Quantity of ${s.symbol}`}
                className="h-8 w-24 rounded-lg border border-line bg-card px-2 text-right text-[13px] text-ink"
              />
              @ ₹{formatNumber(s.price, 2)}
            </label>
            <span className="whitespace-nowrap">ST {signed(s.stGain)} · LT {signed(s.ltGain)}</span>
            <span className="whitespace-nowrap">Charges {money(s.charges)}</span>
            <span className="whitespace-nowrap">1% move {money(s.gapRisk1pct)}</span>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[11px] text-muted">Benefit</div>
          <div className="whitespace-nowrap text-[17px] font-semibold tabular-nums text-up">{money(s.netBenefit)}</div>
        </div>
      </div>
    </li>
  );
}

function MemberCard({ tp, onOpen, exemption }: { tp: TaxpayerPlan; onOpen: () => void; exemption: number }) {
  const n = tp.suggestions.length;
  const todo = n === 0 ? (tp.before.tax > 0 ? "No profitable sale now" : "Nothing to do") : `${n} sale${n > 1 ? "s" : ""} · benefit ${money(tp.netBenefit)}`;
  return (
    <li>
      <button type="button" onClick={onOpen} className="w-full rounded-xl border border-line bg-raised/60 p-3 text-left transition hover:border-brand-blue/50 sm:p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="truncate font-semibold text-ink">{tp.name}</span>
          <span className="whitespace-nowrap text-[13px] tabular-nums text-muted">
            {money(tp.before.tax)} → <span className={tp.after.tax < tp.before.tax ? "text-up" : "text-ink"}>{money(tp.after.tax)}</span>
          </span>
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 text-[12px] tabular-nums text-muted">
          <span className="whitespace-nowrap">STCG {signed(tp.realised.st)}</span>
          <span className="whitespace-nowrap">LTCG {signed(tp.realised.lt)}</span>
        </div>
        <div className={`mt-1 text-[13px] ${n ? "font-semibold text-up" : "text-muted"}`}>{todo}</div>
        <div className="mt-3">
          <ExemptionBar used={exemption - tp.after.exemptionLeft} total={exemption} />
        </div>
      </button>
    </li>
  );
}
