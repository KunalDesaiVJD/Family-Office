"use client";

import { useMemo, useState, useTransition } from "react";

import { Badge, Button, Card } from "@/components/ui";
import { cancelBuyback, saveHarvestProfile, sendBuyback, startHarvest, type HarvestActionResult } from "@/app/(app)/tax-centre/harvesting/actions";
import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { simulateSale, type HarvestPlan, type Suggestion, type TaxpayerPlan } from "@/lib/tax/harvest";
import type { AccountSource, BuybackBasketView } from "@/server/data/harvest";

const signed = (n: number) => (Math.abs(n) < 0.005 ? formatINR(0) : `${n > 0 ? "+" : "-"}${formatINR(Math.abs(n))}`);
const tone = (n: number) => (n > 0.005 ? "text-emerald-700" : n < -0.005 ? "text-red-600" : "text-muted");
const th = "px-3 py-2 text-left text-[12px] font-semibold uppercase tracking-wide text-muted";
const td = "px-3 py-2 align-top";
const input = "w-full rounded-md border border-slate-200 px-2 py-1.5 text-sm text-ink";

function Notice({ result }: { result: HarvestActionResult }) {
  if (result.ok) return <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{result.ok}</p>;
  if (result.error) return <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{result.error}</p>;
  return null;
}

interface Props {
  plan: HarvestPlan;
  buybacks: BuybackBasketView[];
  sources: AccountSource[];
  query: Record<string, string>;
}

export function HarvestClient({ plan, buybacks, sources, query }: Props) {
  const all = useMemo(() => plan.taxpayers.flatMap((t) => t.suggestions), [plan]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(all.filter((s) => !s.noOrders).map((s) => s.positionKey)));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [result, setResult] = useState<HarvestActionResult>({});
  const [pending, start] = useTransition();
  const [member, setMember] = useState("all");
  const names = new Map(plan.taxpayers.map((t) => [t.key, t.name]));

  const toggle = (k: string) =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const qtyOf = (s: Suggestion) => Number(qty[s.positionKey] ?? s.quantity);
  const chosen = all.filter((s) => ticked.has(s.positionKey) && !s.noOrders);
  const value = chosen.reduce((sum, s) => sum + qtyOf(s) * s.price, 0);
  const planOnly = all.filter((s) => s.noOrders).length;

  const submit = () => {
    if (chosen.length === 0) return;
    const ok = window.confirm(`Send ${chosen.length} limit sell order${chosen.length > 1 ? "s" : ""} worth about ${formatINR(value)} to Angel now? The matching buy-back will be ready from the next trading day.`);
    if (!ok) return;
    start(async () => setResult(await startHarvest(chosen.map((s) => ({ positionKey: s.positionKey, quantity: qtyOf(s) })), query)));
  };

  const lots = plan.lots.filter((l) => member === "all" || l.taxpayer === member).sort((a, b) => a.gain - b.gain);
  const daysLeft = Math.max(0, Math.round((Date.parse(`${plan.fyEnd}T00:00:00Z`) - Date.parse(`${plan.asOf}T00:00:00Z`)) / 86_400_000));
  const exportHref = `/tax-centre/harvesting/export?${new URLSearchParams(query).toString()}`;

  return (
    <div className="space-y-6">
      {buybacks.length > 0 && (
        <Card title="Buy-backs waiting" description="Shares sold for harvesting. Each buy-back buys exactly what was sold, at the latest price, from 9:15 AM on the next trading day.">
          <div className="space-y-4">
            {buybacks.map((b) => (
              <div key={b.id} className="rounded-lg border border-slate-100 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-ink">{b.name}</div>
                    <div className="text-xs text-muted">{b.ready ? "Ready to send" : `Opens ${b.notBefore ? formatDateTime(b.notBefore) : "next trading day"}`}</div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" disabled={pending} onClick={() => start(async () => setResult(await cancelBuyback(b.id)))}>
                      Drop
                    </Button>
                    <Button disabled={pending || !b.ready} onClick={() => start(async () => setResult(await sendBuyback(b.id)))}>
                      Buy back now
                    </Button>
                  </div>
                </div>
                <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                  {b.legs.map((l, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{l.symbol} · {l.account}</span>
                      <span className="text-muted">sold {formatNumber(l.sold)} of {formatNumber(l.quantity)} · {l.sellStatus.replace(/_/g, " ").toLowerCase()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card
        padded={false}
        title="Family at a glance"
        description={`Each member is a separate taxpayer. ${daysLeft} days left in the tax year (to ${formatDate(plan.fyEnd)}).`}
        action={<a href={exportHref} className="font-semibold">Download plan (CSV)</a>}
      >
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className={th}>Member</th>
                <th className={`${th} text-right`}>Realised STCG</th>
                <th className={`${th} text-right`}>Realised LTCG</th>
                <th className={`${th} text-right`}>Exemption left</th>
                <th className={`${th} text-right`}>Tax now</th>
                <th className={`${th} text-right`}>Tax after plan</th>
                <th className={`${th} text-right`}>Net benefit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.taxpayers.map((t) => (
                <tr key={t.key}>
                  <td className={`${td} font-medium text-ink`}><a href={`#tp-${t.key}`}>{t.name}</a></td>
                  <td className={`${td} text-right ${tone(t.realised.st)}`}>{signed(t.realised.st)}</td>
                  <td className={`${td} text-right ${tone(t.realised.lt)}`}>{signed(t.realised.lt)}</td>
                  <td className={`${td} text-right`}>{formatINR(t.before.exemptionLeft)}</td>
                  <td className={`${td} text-right`}>{formatINR(t.before.tax)}</td>
                  <td className={`${td} text-right`}>{formatINR(t.after.tax)}</td>
                  <td className={`${td} text-right font-semibold text-emerald-700`}>{formatINR(t.netBenefit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Notice result={result} />

      {plan.taxpayers.map((t) => (
        <TaxpayerCard key={t.key} t={t} ticked={ticked} toggle={toggle} qty={qty} setQty={setQty} />
      ))}

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl2 bg-brand-navy px-5 py-4 text-white shadow-card">
        <div className="text-sm">
          {chosen.length} sale{chosen.length === 1 ? "" : "s"} ticked · about {formatINR(value)} · net benefit {formatINR(chosen.reduce((s, x) => s + x.netBenefit, 0))}
          {planOnly > 0 && <span className="ml-2 text-white/70">({planOnly} plan-only, account not connected)</span>}
        </div>
        <button
          type="button"
          onClick={submit}
          disabled={pending || chosen.length === 0}
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
        >
          {pending ? "Sending…" : "Sell today, buy back next trading day"}
        </button>
      </div>

      <DeadlineCard plan={plan} names={names} daysLeft={daysLeft} />

      <WhatIf plan={plan} names={names} />

      <Card padded={false} title="Where the numbers come from" description="Angel's tax P&L statement gives realised gains and each holding's long- and short-term quantity (Angel's FIFO since 2010, grandfathered cost included). Trades after the statement date come from contract notes and the office PC.">
        <ul className="divide-y divide-slate-100 text-sm">
          {sources.map((s) => (
            <li key={s.account} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 sm:px-7">
              <span className="font-medium text-ink">{s.account}</span>
              <span className="text-muted">
                {s.source} · {s.connected ? <span className="text-emerald-700">connected to Angel</span> : <span className="text-amber-700">not connected: plan only</span>}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {(plan.blocked.length > 0 || plan.warnings.length > 0) && (
        <Card title="Held back and notes" description="Held-back holdings are left out of the plan until the reason is fixed.">
          <ul className="space-y-1 text-sm">
            {plan.blocked.map((b) => (
              <li key={`b-${b.positionKey}`}>
                <Badge tone="danger">Held back</Badge> <span className="font-medium text-ink">{b.symbol}</span> · {b.account}: <span className="text-muted">{b.reason}</span>
              </li>
            ))}
            {plan.warnings.map((w) => (
              <li key={`w-${w.positionKey}`}>
                <Badge tone="warning">Note</Badge> <span className="font-medium text-ink">{w.symbol}</span> · {w.account}: <span className="text-muted">{w.note}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        padded={false}
        title="Every open lot, biggest loss first"
        description="Unrealised gain or loss per purchase at the latest price, and whether a sale today would be short or long term."
        action={
          <select aria-label="Member" value={member} onChange={(e) => setMember(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm text-ink">
            <option value="all">All members</option>
            {plan.taxpayers.map((t) => (
              <option key={t.key} value={t.key}>{t.name}</option>
            ))}
          </select>
        }
      >
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className={th}>Stock</th>
                <th className={th}>Account</th>
                <th className={th}>Bought on</th>
                <th className={`${th} text-right`}>Qty</th>
                <th className={`${th} text-right`}>Cost / share</th>
                <th className={`${th} text-right`}>Price</th>
                <th className={`${th} text-right`}>Gain / loss</th>
                <th className={th}>Term today</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lots.slice(0, 400).map((l, i) => (
                <tr key={`${l.positionKey}-${i}`}>
                  <td className={`${td} font-medium text-ink`}>{l.symbol}</td>
                  <td className={td}>{l.account}</td>
                  <td className={td}>{l.buyDate ? formatDate(l.buyDate) : <span className="text-muted">Earlier (Angel statement)</span>}</td>
                  <td className={`${td} text-right`}>{formatNumber(l.quantity)}</td>
                  <td className={`${td} text-right`}>{formatNumber(l.costPerShare, 2)}</td>
                  <td className={`${td} text-right`}>{l.price > 0 ? formatNumber(l.price, 2) : "–"}</td>
                  <td className={`${td} text-right font-medium ${tone(l.gain)}`}>{l.price > 0 ? signed(l.gain) : "–"}</td>
                  <td className={td}>
                    {l.term === "LT" ? (
                      <Badge tone="success">Long term</Badge>
                    ) : l.longTermFrom ? (
                      <span className="text-xs text-muted">Short term · long term from {formatDate(l.longTermFrom)}</span>
                    ) : (
                      <span className="text-xs text-muted">Short term</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lots.length > 400 && <p className="px-4 py-3 text-xs text-muted">Showing 400 of {formatNumber(lots.length)} lots. The CSV has all of them.</p>}
        </div>
      </Card>
    </div>
  );
}

function TaxpayerCard({
  t,
  ticked,
  toggle,
  qty,
  setQty,
}: {
  t: TaxpayerPlan;
  ticked: Set<string>;
  toggle: (k: string) => void;
  qty: Record<string, string>;
  setQty: (f: (q: Record<string, string>) => Record<string, string>) => void;
}) {
  const stats: [string, string, string?][] = [
    ["Realised STCG", signed(t.realised.st), tone(t.realised.st)],
    ["Realised LTCG", signed(t.realised.lt), tone(t.realised.lt)],
    ["LTCG exemption left", formatINR(t.before.exemptionLeft)],
    ["Unrealised short term", `${signed(t.unrealised.stGain)} / ${signed(t.unrealised.stLoss)}`],
    ["Unrealised long term", `${signed(t.unrealised.ltGain)} / ${signed(t.unrealised.ltLoss)}`],
    ["Tax now → after plan", `${formatINR(t.before.tax)} → ${formatINR(t.after.tax)}`],
  ];
  return (
    <div id={`tp-${t.key}`}>
      <Card
        padded={false}
        title={t.name}
        description={`${t.pan ? `PAN ${t.pan.slice(0, 2)}xxxxx${t.pan.slice(-3)} · ` : ""}${t.realisedNote ?? ""}${t.after.carryForward > 0 ? ` · loss to carry forward ${formatINR(t.after.carryForward)}` : ""}`}
      >
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 sm:px-7 lg:grid-cols-6">
          {stats.map(([label, value, cls]) => (
            <div key={label}>
              <dt className="text-[12px] text-muted">{label}</dt>
              <dd className={`text-sm font-semibold ${cls ?? "text-ink"}`}>{value}</dd>
            </div>
          ))}
        </dl>
        <ProfileEditor t={t} />
        {t.suggestions.length === 0 ? (
          <p className="border-t border-slate-100 px-5 py-4 text-sm text-muted sm:px-7">
            No sale worth making now: {t.before.tax === 0 && t.before.exemptionLeft === 0 ? "nothing to save." : "the tax saved would not beat the charges, or there is nothing to set off."}
          </p>
        ) : (
          <div className="overflow-x-auto border-t border-slate-100">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className={th}><span className="sr-only">Include</span></th>
                  <th className={th}>Sell</th>
                  <th className={th}>Account</th>
                  <th className={`${th} text-right`}>Qty (FIFO)</th>
                  <th className={`${th} text-right`}>Price</th>
                  <th className={`${th} text-right`}>Short term</th>
                  <th className={`${th} text-right`}>Long term</th>
                  <th className={`${th} text-right`}>Tax saved</th>
                  <th className={`${th} text-right`}>Future tax avoided</th>
                  <th className={`${th} text-right`}>Charges</th>
                  <th className={`${th} text-right`}>Net benefit</th>
                  <th className={`${th} text-right`}>1% move</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {t.suggestions.map((s) => (
                  <tr key={s.positionKey}>
                    <td className={td}>
                      <input type="checkbox" aria-label={`Include ${s.symbol}`} disabled={Boolean(s.noOrders)} checked={ticked.has(s.positionKey) && !s.noOrders} onChange={() => toggle(s.positionKey)} />
                    </td>
                    <td className={td}>
                      <div className="font-medium text-ink">{s.symbol}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <Badge tone={s.kind === "BOOK_LOSS" ? "warning" : "success"}>{s.kind === "BOOK_LOSS" ? "Book loss" : "Use exemption"}</Badge>
                        {s.noOrders && <Badge tone="neutral">Plan only</Badge>}
                      </div>
                    </td>
                    <td className={td}>{s.account}</td>
                    <td className={`${td} text-right`}>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        aria-label={`Quantity of ${s.symbol}`}
                        value={qty[s.positionKey] ?? String(s.quantity)}
                        onChange={(e) => setQty((q) => ({ ...q, [s.positionKey]: e.target.value }))}
                        className="w-24 rounded-md border border-slate-200 px-2 py-1 text-right"
                      />
                    </td>
                    <td className={`${td} text-right`}>{formatNumber(s.price, 2)}</td>
                    <td className={`${td} text-right ${tone(s.stGain)}`}>{signed(s.stGain)}</td>
                    <td className={`${td} text-right ${tone(s.ltGain)}`}>{signed(s.ltGain)}</td>
                    <td className={`${td} text-right`}>{formatINR(s.taxSaved)}</td>
                    <td className={`${td} text-right`}>{formatINR(s.futureTaxAvoided)}</td>
                    <td className={`${td} text-right text-muted`}>{formatINR(s.charges)}</td>
                    <td className={`${td} text-right font-semibold text-emerald-700`}>{formatINR(s.netBenefit)}</td>
                    <td className={`${td} text-right text-muted`}>{formatINR(s.gapRisk1pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ProfileEditor({ t }: { t: TaxpayerPlan }) {
  const a = t.adjust;
  const [f, setF] = useState({
    surcharge: String(a?.surcharge ?? t.surcharge),
    bfStLoss: String(a?.bfStLoss ?? 0),
    bfLtLoss: String(a?.bfLtLoss ?? 0),
    otherSt: String(a?.otherSt ?? 0),
    otherLt: String(a?.otherLt ?? 0),
  });
  const [res, setRes] = useState<HarvestActionResult>({});
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = () =>
    start(async () =>
      setRes(
        await saveHarvestProfile({
          taxpayerKey: t.key,
          surcharge: Number(f.surcharge),
          bfStLoss: Number(f.bfStLoss) || 0,
          bfLtLoss: Number(f.bfLtLoss) || 0,
          otherSt: Number(f.otherSt) || 0,
          otherLt: Number(f.otherLt) || 0,
        }),
      ),
    );
  const summary = a && (a.bfStLoss || a.bfLtLoss || a.otherSt || a.otherLt)
    ? `Includes: b/f losses ${formatINR(a.bfStLoss + a.bfLtLoss)}, other gains ${signed(a.otherSt + a.otherLt)}, surcharge ${t.surcharge * 100}%`
    : `Surcharge ${t.surcharge * 100}% · no brought-forward losses or outside gains entered`;
  return (
    <details className="border-t border-slate-100 px-5 py-3 sm:px-7">
      <summary className="cursor-pointer text-sm text-brand-blue">{summary} · Edit</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-5">
        <label className="text-xs text-muted">
          Surcharge
          <select value={f.surcharge} onChange={set("surcharge")} className={input}>
            <option value="0">None</option>
            <option value="0.1">10%</option>
            <option value="0.15">15% (cap)</option>
          </select>
        </label>
        <label className="text-xs text-muted">
          Short-term loss brought forward
          <input type="number" min={0} value={f.bfStLoss} onChange={set("bfStLoss")} className={input} />
        </label>
        <label className="text-xs text-muted">
          Long-term loss brought forward
          <input type="number" min={0} value={f.bfLtLoss} onChange={set("bfLtLoss")} className={input} />
        </label>
        <label className="text-xs text-muted">
          Other short-term gains this year
          <input type="number" value={f.otherSt} onChange={set("otherSt")} className={input} />
        </label>
        <label className="text-xs text-muted">
          Other long-term gains this year
          <input type="number" value={f.otherLt} onChange={set("otherLt")} className={input} />
        </label>
      </div>
      <p className="mt-2 text-xs text-muted">Brought-forward losses: from the member&apos;s last return (up to 8 years). Other gains: other brokers or equity mutual funds; a net loss can be entered as a negative number.</p>
      <div className="mt-2 flex items-center gap-3">
        <Button disabled={pending} onClick={save}>{pending ? "Saving…" : "Save and work out again"}</Button>
        {res.ok && <span className="text-sm text-emerald-700">{res.ok}</span>}
        {res.error && <span className="text-sm text-red-600">{res.error}</span>}
      </div>
    </details>
  );
}

function DeadlineCard({ plan, names, daysLeft }: { plan: HarvestPlan; names: Map<string, string>; daysLeft: number }) {
  return (
    <Card
      padded={false}
      title={`Before 31 March: ${daysLeft} days left`}
      description="Lots whose holding period crosses 12 months before the tax year ends. A short-term gain is usually better sold after it turns long term (12.5% instead of 20%, and the exemption may cover it). A short-term loss is worth more booked before it turns long term (it can be set against short-term gains)."
    >
      {plan.deadlines.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted sm:px-7">No dated lot changes term before {formatDate(plan.fyEnd)}.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className={th}>Long term from</th>
                <th className={th}>Member</th>
                <th className={th}>Stock</th>
                <th className={th}>Advice</th>
                <th className={`${th} text-right`}>Qty</th>
                <th className={`${th} text-right`}>Gain / loss</th>
                <th className={`${th} text-right`}>Tax difference</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plan.deadlines.map((d, i) => (
                <tr key={i}>
                  <td className={td}>{formatDate(d.longTermFrom)}</td>
                  <td className={td}>{names.get(d.taxpayer)}</td>
                  <td className={`${td} font-medium text-ink`}>{d.symbol}<div className="text-xs font-normal text-muted">{d.account}</div></td>
                  <td className={td}>
                    {d.kind === "WAIT_FOR_LONG_TERM" ? <Badge tone="success">Hold until this date</Badge> : <Badge tone="warning">Book the loss before this date</Badge>}
                  </td>
                  <td className={`${td} text-right`}>{formatNumber(d.quantity)}</td>
                  <td className={`${td} text-right ${tone(d.gain)}`}>{signed(d.gain)}</td>
                  <td className={`${td} text-right`}>up to {formatINR(d.taxDifference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function WhatIf({ plan, names }: { plan: HarvestPlan; names: Map<string, string> }) {
  const positions = useMemo(() => plan.positions.filter((p) => p.lots.length > 0).sort((a, b) => a.account.localeCompare(b.account) || a.symbol.localeCompare(b.symbol)), [plan]);
  const [key, setKey] = useState(positions[0]?.key ?? "");
  const pos = positions.find((p) => p.key === key);
  const held = pos ? pos.lots.reduce((s, l) => s + l.quantity, 0) : 0;
  const [q, setQ] = useState("");
  const [price, setPrice] = useState("");
  const [date, setDate] = useState(plan.asOf);
  const tp = plan.taxpayers.find((t) => t.key === pos?.taxpayer);
  const sim = pos && tp
    ? simulateSale(tp.start, pos, Number(q || held), Number(price || pos.price), date || plan.asOf, { ...plan.rules, surcharge: tp.surcharge })
    : null;
  if (positions.length === 0) return null;
  return (
    <Card title="What if I sell…" description="Try any holding, quantity, price and sale date. Shares go out oldest first (FIFO); the result is against this member's tax so far, before the suggested plan.">
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-xs text-muted sm:col-span-2">
          Holding
          <select
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setQ("");
              setPrice("");
            }}
            className={input}
          >
            {positions.map((p) => (
              <option key={p.key} value={p.key}>
                {p.symbol} · {p.account} · {formatNumber(p.lots.reduce((s, l) => s + l.quantity, 0))} shares
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          Quantity (of {formatNumber(held)})
          <input type="number" min={1} max={held} value={q} placeholder={String(held)} onChange={(e) => setQ(e.target.value)} className={input} />
        </label>
        <label className="text-xs text-muted">
          Price
          <input type="number" min={0} step="0.05" value={price} placeholder={pos ? pos.price.toFixed(2) : ""} onChange={(e) => setPrice(e.target.value)} className={input} />
        </label>
        <label className="text-xs text-muted">
          Sale date
          <input type="date" value={date} min={plan.asOf} max={plan.fyEnd} onChange={(e) => setDate(e.target.value)} className={input} />
        </label>
      </div>
      {sim && tp && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-6">
          <div>
            <dt className="text-[12px] text-muted">Member</dt>
            <dd className="text-sm font-semibold text-ink">{names.get(tp.key)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Short-term gain</dt>
            <dd className={`text-sm font-semibold ${tone(sim.stGain)}`}>{signed(sim.stGain)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Long-term gain</dt>
            <dd className={`text-sm font-semibold ${tone(sim.ltGain)}`}>{signed(sim.ltGain)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Tax for the year</dt>
            <dd className="text-sm font-semibold text-ink">{formatINR(sim.before.tax)} → {formatINR(sim.after.tax)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Change in tax</dt>
            <dd className={`text-sm font-semibold ${tone(-sim.taxChange)}`}>{signed(sim.taxChange)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">Sale charges · money in</dt>
            <dd className="text-sm font-semibold text-ink">{formatINR(sim.charges)} · {formatINR(sim.proceeds)}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}
