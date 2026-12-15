"use client";

import { useMemo, useState, useTransition } from "react";

import { Badge, Button, Card } from "@/components/ui";
import { cancelBuyback, sendBuyback, startHarvest, type HarvestActionResult } from "@/app/(app)/tax-centre/harvesting/actions";
import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import type { HarvestPlan, Suggestion, TaxpayerPlan } from "@/lib/tax/harvest";
import type { BuybackBasketView } from "@/server/data/harvest";

const signed = (n: number) => (n === 0 ? formatINR(0) : `${n > 0 ? "+" : "-"}${formatINR(Math.abs(n))}`);
const tone = (n: number) => (n > 0 ? "text-emerald-700" : n < 0 ? "text-red-600" : "text-muted");
const th = "px-3 py-2 text-left text-[12px] font-semibold uppercase tracking-wide text-muted";
const td = "px-3 py-2 align-top";

function Notice({ result }: { result: HarvestActionResult }) {
  if (result.ok) return <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{result.ok}</p>;
  if (result.error) return <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{result.error}</p>;
  return null;
}

interface Props {
  plan: HarvestPlan;
  buybacks: BuybackBasketView[];
  query: Record<string, string>;
}

export function HarvestClient({ plan, buybacks, query }: Props) {
  const all = useMemo(() => plan.taxpayers.flatMap((t) => t.suggestions), [plan]);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(all.map((s) => s.positionKey)));
  const [qty, setQty] = useState<Record<string, string>>({});
  const [result, setResult] = useState<HarvestActionResult>({});
  const [pending, start] = useTransition();
  const [member, setMember] = useState("all");

  const toggle = (k: string) => setTicked((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });
  const qtyOf = (s: Suggestion) => Number(qty[s.positionKey] ?? s.quantity);
  const chosen = all.filter((s) => ticked.has(s.positionKey));
  const value = chosen.reduce((sum, s) => sum + qtyOf(s) * s.price, 0);

  const submit = () => {
    if (chosen.length === 0) return;
    const ok = window.confirm(`Send ${chosen.length} limit sell order${chosen.length > 1 ? "s" : ""} worth about ${formatINR(value)} to Angel now? The matching buy-back will be ready from the next trading day.`);
    if (!ok) return;
    start(async () => setResult(await startHarvest(chosen.map((s) => ({ positionKey: s.positionKey, quantity: qtyOf(s) })), query)));
  };

  const lots = plan.lots
    .filter((l) => member === "all" || l.taxpayer === member)
    .sort((a, b) => a.gain - b.gain);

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

      <Notice result={result} />

      {plan.taxpayers.map((t) => (
        <TaxpayerCard key={t.key} t={t} ticked={ticked} toggle={toggle} qty={qty} setQty={setQty} />
      ))}

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl2 bg-brand-navy px-5 py-4 text-white shadow-card">
        <div className="text-sm">
          {chosen.length} sale{chosen.length === 1 ? "" : "s"} ticked · about {formatINR(value)} · net benefit {formatINR(chosen.reduce((s, x) => s + x.netBenefit, 0))}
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

      {plan.blocked.length > 0 && (
        <Card title="Held back" description="These holdings are left out of the plan until the reason is fixed.">
          <ul className="space-y-1 text-sm">
            {plan.blocked.map((b) => (
              <li key={b.positionKey}>
                <span className="font-medium text-ink">{b.symbol}</span> · {b.account}: <span className="text-muted">{b.reason}</span>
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
              {lots.slice(0, 300).map((l, i) => (
                <tr key={`${l.positionKey}-${i}`}>
                  <td className={`${td} font-medium text-ink`}>{l.symbol}</td>
                  <td className={td}>{l.account}</td>
                  <td className={td}>{formatDate(l.buyDate)}</td>
                  <td className={`${td} text-right`}>{formatNumber(l.quantity)}</td>
                  <td className={`${td} text-right`}>{formatNumber(l.costPerShare, 2)}</td>
                  <td className={`${td} text-right`}>{l.price > 0 ? formatNumber(l.price, 2) : "–"}</td>
                  <td className={`${td} text-right font-medium ${tone(l.gain)}`}>{l.price > 0 ? signed(l.gain) : "–"}</td>
                  <td className={td}>
                    {l.term === "LT" ? <Badge tone="success">Long term</Badge> : <span className="text-xs text-muted">Short term · long term from {formatDate(l.longTermFrom ?? "")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lots.length > 300 && <p className="px-4 py-3 text-xs text-muted">Showing 300 of {formatNumber(lots.length)} lots.</p>}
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
    <Card
      padded={false}
      title={t.name}
      description={`${t.pan ? `PAN ${t.pan.slice(0, 2)}xxxxx${t.pan.slice(-3)} · ` : ""}a separate taxpayer. Net benefit of the suggestions: ${formatINR(t.netBenefit)}${t.after.carryForward > 0 ? ` · loss to carry forward ${formatINR(t.after.carryForward)}` : ""}.`}
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 sm:px-7 lg:grid-cols-6">
        {stats.map(([label, value, cls]) => (
          <div key={label}>
            <dt className="text-[12px] text-muted">{label}</dt>
            <dd className={`text-sm font-semibold ${cls ?? "text-ink"}`}>{value}</dd>
          </div>
        ))}
      </dl>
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
                    <input type="checkbox" aria-label={`Include ${s.symbol}`} checked={ticked.has(s.positionKey)} onChange={() => toggle(s.positionKey)} />
                  </td>
                  <td className={td}>
                    <div className="font-medium text-ink">{s.symbol}</div>
                    <Badge tone={s.kind === "BOOK_LOSS" ? "warning" : "success"}>{s.kind === "BOOK_LOSS" ? "Book loss" : "Use exemption"}</Badge>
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
  );
}
