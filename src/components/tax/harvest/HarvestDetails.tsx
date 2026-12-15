"use client";

import { useMemo, useState, useTransition } from "react";

import { saveHarvestProfile, type HarvestActionResult } from "@/app/(app)/tax-centre/harvesting/actions";
import { formatDate, formatNumber } from "@/lib/format";
import type { HarvestPlan, LotView, TaxpayerPlan } from "@/lib/tax/harvest";
import type { AccountSource } from "@/server/data/harvest";
import { ExemptionBar, Pill, Section, Stat, fieldCls, money, signed, toneOf } from "./ui";

const th = "whitespace-nowrap px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted";
const td = "whitespace-nowrap px-4 py-2.5 tabular-nums";

/* ------------------------------------------------------------------ deadlines */

export function Deadlines({ plan, names, daysLeft }: { plan: HarvestPlan; names: Map<string, string>; daysLeft: number }) {
  const items = plan.deadlines;
  return (
    <Section
      title="Before 31 March"
      sub={`${daysLeft} days left. Lots that turn long term before the year ends.`}
      action={<Pill tone={items.length ? "amber" : "neutral"}>{items.length} to watch</Pill>}
    >
      {items.length === 0 ? (
        <p className="px-5 pb-5 text-sm text-muted sm:px-6">No holding changes from short to long term before {formatDate(plan.fyEnd)}.</p>
      ) : (
        <ul className="max-h-[420px] space-y-2 overflow-y-auto px-3 pb-3 sm:px-4">
          {items.map((d, i) => {
            const wait = d.kind === "WAIT_FOR_LONG_TERM";
            return (
              <li key={i} className="rounded-xl border border-line bg-raised/60 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{d.symbol}</span>
                      <Pill tone={wait ? "up" : "amber"}>{wait ? "Hold until" : "Book loss before"} {formatDate(d.longTermFrom)}</Pill>
                    </div>
                    <div className="mt-1 truncate text-[12px] text-muted">
                      {d.account} · {formatNumber(d.quantity)} shares
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className={`whitespace-nowrap text-[14px] font-semibold tabular-nums ${toneOf(d.gain)}`}>{signed(d.gain)}</div>
                    <div className="whitespace-nowrap text-[11px] text-muted">tax gap up to {money(d.taxDifference)}</div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ lots */

type LotSort = "loss" | "gain" | "symbol";

export function LotsExplorer({ plan, names }: { plan: HarvestPlan; names: Map<string, string> }) {
  const [member, setMember] = useState("all");
  const [term, setTerm] = useState<"all" | "ST" | "LT">("all");
  const [sort, setSort] = useState<LotSort>("loss");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(50);

  const lots = useMemo(() => {
    const needle = q.trim().toUpperCase();
    const list = plan.lots.filter(
      (l) => (member === "all" || l.taxpayer === member) && (term === "all" || l.term === term) && (!needle || l.symbol.includes(needle) || l.account.toUpperCase().includes(needle)),
    );
    const cmp: Record<LotSort, (a: LotView, b: LotView) => number> = {
      loss: (a, b) => a.gain - b.gain,
      gain: (a, b) => b.gain - a.gain,
      symbol: (a, b) => a.symbol.localeCompare(b.symbol) || a.account.localeCompare(b.account),
    };
    return list.sort(cmp[sort]);
  }, [plan, member, term, sort, q]);

  const total = lots.reduce((s, l) => s + (l.price > 0 ? l.gain : 0), 0);
  const shown = lots.slice(0, limit);

  return (
    <Section
      title="Every open lot"
      sub={`${formatNumber(lots.length)} lots · unrealised ${signed(total)}`}
      action={
        <div className="flex flex-wrap gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stock or account" aria-label="Search lots" className={`${fieldCls} h-9 w-full sm:w-48`} />
          <select aria-label="Member" value={member} onChange={(e) => setMember(e.target.value)} className={`${fieldCls} h-9 w-auto`}>
            <option value="all">All members</option>
            {plan.taxpayers.map((t) => (
              <option key={t.key} value={t.key}>{t.name}</option>
            ))}
          </select>
          <select aria-label="Term" value={term} onChange={(e) => setTerm(e.target.value as typeof term)} className={`${fieldCls} h-9 w-auto`}>
            <option value="all">Short and long term</option>
            <option value="ST">Short term</option>
            <option value="LT">Long term</option>
          </select>
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as LotSort)} className={`${fieldCls} h-9 w-auto`}>
            <option value="loss">Biggest loss first</option>
            <option value="gain">Biggest gain first</option>
            <option value="symbol">Stock A to Z</option>
          </select>
        </div>
      }
    >
      {/* Laptop and up: a table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full text-[13px]">
          <thead className="border-y border-line bg-raised/50">
            <tr>
              <th className={th}>Stock</th>
              <th className={th}>Account</th>
              <th className={th}>Bought</th>
              <th className={`${th} text-right`}>Qty</th>
              <th className={`${th} text-right`}>Cost</th>
              <th className={`${th} text-right`}>Price</th>
              <th className={`${th} text-right`}>Gain / loss</th>
              <th className={th}>Term</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((l, i) => (
              <tr key={`${l.positionKey}-${i}`} className="hover:bg-raised/40">
                <td className={`${td} font-semibold text-ink`}>{l.symbol}</td>
                <td className={`${td} text-muted`}>{l.account}</td>
                <td className={`${td} text-muted`}>{l.buyDate ? formatDate(l.buyDate) : "Before statement"}</td>
                <td className={`${td} text-right text-ink`}>{formatNumber(l.quantity)}</td>
                <td className={`${td} text-right text-muted`}>{formatNumber(l.costPerShare, 2)}</td>
                <td className={`${td} text-right text-ink`}>{l.price > 0 ? formatNumber(l.price, 2) : "–"}</td>
                <td className={`${td} text-right font-semibold ${toneOf(l.gain)}`}>{l.price > 0 ? signed(l.gain) : "–"}</td>
                <td className={`${td} pr-5`}><TermPill l={l} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Phone: one card per lot */}
      <ul className="space-y-2 px-3 md:hidden">
        {shown.map((l, i) => (
          <li key={`${l.positionKey}-${i}`} className="rounded-xl border border-line bg-raised/60 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-ink">{l.symbol}</div>
                <div className="truncate text-[12px] text-muted">{l.account}</div>
              </div>
              <div className={`whitespace-nowrap text-[15px] font-semibold tabular-nums ${toneOf(l.gain)}`}>{l.price > 0 ? signed(l.gain) : "–"}</div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] tabular-nums text-muted">
              <span>{formatNumber(l.quantity)} @ {formatNumber(l.costPerShare, 2)}</span>
              <span>Now {l.price > 0 ? formatNumber(l.price, 2) : "–"}</span>
              <span>{l.buyDate ? formatDate(l.buyDate) : "Before statement"}</span>
              <TermPill l={l} />
            </div>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-3 px-5 py-4 text-[12px] text-muted sm:px-6">
        <span>Showing {formatNumber(shown.length)} of {formatNumber(lots.length)}. The download has every lot.</span>
        {lots.length > limit && (
          <button type="button" onClick={() => setLimit((n) => n + 100)} className="rounded-lg border border-line px-3 py-1.5 font-medium text-ink hover:border-brand-blue/50">
            Show 100 more
          </button>
        )}
      </div>
    </Section>
  );
}

function TermPill({ l }: { l: LotView }) {
  if (l.term === "LT") return <Pill tone="up">Long term</Pill>;
  return <Pill tone="blue">{l.longTermFrom ? `Short · LT from ${formatDate(l.longTermFrom)}` : "Short term"}</Pill>;
}

/* ------------------------------------------------------------------ member detail */

export function MemberDetail({ tp, plan }: { tp: TaxpayerPlan; plan: HarvestPlan }) {
  const lots = plan.lots.filter((l) => l.taxpayer === tp.key);
  const byStock = useMemo(() => {
    const m = new Map<string, { symbol: string; account: string; qty: number; gain: number; st: number; lt: number }>();
    for (const l of lots) {
      const k = l.positionKey;
      const row = m.get(k) ?? { symbol: l.symbol, account: l.account, qty: 0, gain: 0, st: 0, lt: 0 };
      row.qty += l.quantity;
      if (l.price > 0) {
        row.gain += l.gain;
        if (l.term === "LT") row.lt += l.gain;
        else row.st += l.gain;
      }
      m.set(k, row);
    }
    return [...m.values()].sort((a, b) => a.gain - b.gain);
  }, [lots]);
  const ex = plan.rules.ltExemption;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 rounded-2xl bg-raised/60 p-4">
        <Stat label="Tax now" value={money(tp.before.tax)} size="lg" />
        <Stat label="After the plan" value={money(tp.after.tax)} size="lg" tone={tp.after.tax < tp.before.tax ? "text-up" : "text-ink"} />
        <Stat label="Realised STCG" value={signed(tp.realised.st)} tone={toneOf(tp.realised.st)} />
        <Stat label="Realised LTCG" value={signed(tp.realised.lt)} tone={toneOf(tp.realised.lt)} />
        <Stat label="Unrealised short term" value={signed(tp.unrealised.stGain + tp.unrealised.stLoss)} tone={toneOf(tp.unrealised.stGain + tp.unrealised.stLoss)} sub={`${signed(tp.unrealised.stGain)} gains · ${signed(tp.unrealised.stLoss)} losses`} />
        <Stat label="Unrealised long term" value={signed(tp.unrealised.ltGain + tp.unrealised.ltLoss)} tone={toneOf(tp.unrealised.ltGain + tp.unrealised.ltLoss)} sub={`${signed(tp.unrealised.ltGain)} gains · ${signed(tp.unrealised.ltLoss)} losses`} />
        <div className="col-span-2">
          <ExemptionBar used={ex - tp.after.exemptionLeft} total={ex} />
        </div>
        {tp.after.carryForward > 0 && (
          <div className="col-span-2 text-[12px] text-muted">Loss to carry forward after the plan: <span className="font-semibold text-ink">{money(tp.after.carryForward)}</span></div>
        )}
      </div>

      <ProfileEditor key={tp.key} tp={tp} />

      <div>
        <h3 className="mb-2 text-[13px] font-semibold text-ink">Holdings ({byStock.length})</h3>
        {byStock.length === 0 ? (
          <p className="text-sm text-muted">No open holdings found for this member.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {byStock.map((r) => (
              <li key={`${r.symbol}-${r.account}`} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="font-medium text-ink">{r.symbol}</div>
                  <div className="flex flex-wrap gap-x-3 text-[12px] tabular-nums text-muted">
                    <span className="whitespace-nowrap">{formatNumber(r.qty)} shares</span>
                    <span className="whitespace-nowrap">ST {signed(r.st)}</span>
                    <span className="whitespace-nowrap">LT {signed(r.lt)}</span>
                  </div>
                </div>
                <div className={`whitespace-nowrap text-[14px] font-semibold tabular-nums ${toneOf(r.gain)}`}>{signed(r.gain)}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ProfileEditor({ tp }: { tp: TaxpayerPlan }) {
  const a = tp.adjust;
  const [f, setF] = useState({
    surcharge: String(a?.surcharge ?? tp.surcharge),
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
          taxpayerKey: tp.key,
          surcharge: Number(f.surcharge),
          bfStLoss: Number(f.bfStLoss) || 0,
          bfLtLoss: Number(f.bfLtLoss) || 0,
          otherSt: Number(f.otherSt) || 0,
          otherLt: Number(f.otherLt) || 0,
        }),
      ),
    );
  const field = (label: string, k: keyof typeof f, min?: number) => (
    <label className="block text-[12px] text-muted">
      {label}
      <input type="number" inputMode="numeric" min={min} value={f[k]} onChange={set(k)} className={`${fieldCls} mt-1`} />
    </label>
  );
  return (
    <details className="group rounded-2xl border border-line p-4" open={Boolean(a)}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-semibold text-ink">
        <span>Tax inputs for this member</span>
        <span className="text-[12px] font-normal text-brand-blue group-open:hidden">Edit</span>
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block text-[12px] text-muted sm:col-span-2">
          Surcharge band
          <select value={f.surcharge} onChange={set("surcharge")} className={`${fieldCls} mt-1`}>
            <option value="0">None (income up to ₹50 lakh)</option>
            <option value="0.1">10% (₹50 lakh to ₹1 crore)</option>
            <option value="0.15">15% (above ₹1 crore, the cap)</option>
          </select>
        </label>
        {field("Short-term loss brought forward (₹)", "bfStLoss", 0)}
        {field("Long-term loss brought forward (₹)", "bfLtLoss", 0)}
        {field("Other short-term gains this year (₹)", "otherSt")}
        {field("Other long-term gains this year (₹)", "otherLt")}
      </div>
      <p className="mt-2 text-[12px] leading-5 text-muted">Brought-forward losses come from the member&apos;s last return (up to 8 years). Other gains: other brokers or equity mutual funds; enter a net loss as a negative number.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="h-10 rounded-xl bg-brand-blue px-4 text-sm font-semibold text-white disabled:opacity-60">
          {pending ? "Saving…" : "Save and work out again"}
        </button>
        {res.ok && <span className="text-sm text-up">{res.ok}</span>}
        {res.error && <span className="text-sm text-down">{res.error}</span>}
      </div>
    </details>
  );
}

/* ------------------------------------------------------------------ notes */

const RISKS: [string, string][] = [
  ["Price gap overnight", "Between selling today and buying tomorrow the price can move either way. Each action shows the money at stake for a 1% move. Harvest when the benefit clearly beats that."],
  ["Buy back on the next trading day, never the same day", "A sale and a purchase of the same share in one account on the same day are squared off as intraday, so no capital loss or gain is booked. The buy-back stays locked until 9:15 AM on the next weekday."],
  ["Settlement and funds", "Sales settle T+1. The buy-back is checked against Angel's live funds like any other buy, so keep the cash in the account."],
  ["Holding period restarts", "Shares bought back start a new holding period, so gains on them are short term (20%) for 12 months. Loss harvesting mostly defers tax: the lower cost means a larger gain later."],
  ["FIFO is fixed by law", "The depository delivers the oldest shares first. A loss in a recent lot can only be booked by selling the older lots before it, which is why some actions sell more than the losing lot."],
  ["Anti-avoidance", "India has no wash-sale rule for shares. GAAR applies only where the tax benefit in the year exceeds ₹3 crore. Dividend and bonus stripping rules can disallow a loss on shares bought just before a record date: check those with your CA."],
  ["Each member is a separate taxpayer", "Gains and losses never cross between PANs and the ₹1,25,000 exemption is per person. Income on shares gifted to a spouse or minor child is clubbed with the giver."],
  ["DDPI or e-DIS", "Selling from the demat needs DDPI or an e-DIS authorisation on each account. Without it Angel rejects the sell order and the reason shows on the order."],
];

export function Notes({ plan, sources }: { plan: HarvestPlan; sources: AccountSource[] }) {
  const held = plan.blocked.length + plan.warnings.length;
  const box = "rounded-2xl bg-card shadow-card";
  const sum = "flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[15px] font-semibold text-ink sm:px-6";
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <details className={box}>
        <summary className={sum}>
          <span>Where the numbers come from</span>
          <Pill tone="blue">{sources.filter((s) => s.connected).length} of {sources.length} connected</Pill>
        </summary>
        <p className="px-5 text-[13px] leading-5 text-muted sm:px-6">Angel&apos;s tax P&amp;L statement gives realised gains and each holding&apos;s long- and short-term quantity (Angel&apos;s FIFO since 2010, grandfathered cost included). Trades after the statement date come from contract notes and the office PC. Accounts not connected to Angel are plan only.</p>
        <ul className="mt-3 divide-y divide-line border-t border-line text-[13px]">
          {sources.map((s) => (
            <li key={s.account} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 sm:px-6">
              <span className="font-medium text-ink">{s.account}</span>
              <span className="flex items-center gap-2 text-muted">
                {s.source}
                <Pill tone={s.connected ? "up" : "amber"}>{s.connected ? "Connected" : "Plan only"}</Pill>
              </span>
            </li>
          ))}
        </ul>
      </details>

      <details className={box} open={held > 0}>
        <summary className={sum}>
          <span>Held back and notes</span>
          <Pill tone={held ? "amber" : "neutral"}>{held}</Pill>
        </summary>
        {held === 0 ? (
          <p className="px-5 pb-5 text-[13px] text-muted sm:px-6">Every holding was planned.</p>
        ) : (
          <ul className="max-h-[360px] divide-y divide-line overflow-y-auto border-t border-line text-[13px]">
            {plan.blocked.map((b) => (
              <li key={`b-${b.positionKey}`} className="px-5 py-2.5 sm:px-6">
                <div className="flex items-center gap-2"><Pill tone="down">Held back</Pill><span className="font-medium text-ink">{b.symbol}</span><span className="text-muted">{b.account}</span></div>
                <div className="mt-1 text-muted">{b.reason}</div>
              </li>
            ))}
            {plan.warnings.map((w) => (
              <li key={`w-${w.positionKey}`} className="px-5 py-2.5 sm:px-6">
                <div className="flex items-center gap-2"><Pill tone="amber">Note</Pill><span className="font-medium text-ink">{w.symbol}</span><span className="text-muted">{w.account}</span></div>
                <div className="mt-1 text-muted">{w.note}</div>
              </li>
            ))}
          </ul>
        )}
      </details>

      <details className={`${box} lg:col-span-2`}>
        <summary className={sum}>
          <span>Before you harvest: rules and risks</span>
          <span className="text-[12px] font-normal text-muted">Tax year 2026-27 · estimates, not tax advice</span>
        </summary>
        <p className="px-5 text-[13px] leading-5 text-muted sm:px-6">Income-tax Act, 2025: STCG 20% (s.196), LTCG 12.5% above ₹1,25,000 (s.198), 4% cess, surcharge capped at 15%. Short-term losses set off against both; long-term losses only against long-term gains; unused losses carry forward 8 years.</p>
        <dl className="grid gap-3 p-5 sm:p-6 md:grid-cols-2">
          {RISKS.map(([title, body]) => (
            <div key={title} className="rounded-xl border border-line bg-raised/50 p-4">
              <dt className="text-[13px] font-semibold text-ink">{title}</dt>
              <dd className="mt-1 text-[13px] leading-5 text-muted">{body}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
