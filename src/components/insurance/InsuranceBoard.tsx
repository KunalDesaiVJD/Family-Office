"use client";

import { useActionState, useMemo, useState } from "react";

import { Badge, Button, SidePanel, type BadgeTone } from "@/components/ui";
import { fieldClass, labelClass } from "@/components/ui/form";
import { ROUTES } from "@/config/routes";
import { formatCompactINR, formatDate, formatINR } from "@/lib/format";
import { markPremiumPaid, type PremiumPaidState } from "@/app/(app)/insurance-vault/actions";
import type { InsurancePolicy } from "@/types/insurance";

const TYPE: Record<InsurancePolicy["type"], string> = {
  term: "Term",
  health: "Health",
  ulip: "ULIP",
  endowment: "Endowment",
  motor: "Motor",
  travel: "Travel",
  general: "General",
};
const STATUS: Record<InsurancePolicy["status"], { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  grace: { label: "Grace", tone: "warning" },
  lapsed: { label: "Lapsed", tone: "danger" },
  matured: { label: "Matured", tone: "neutral" },
};
const ALL = "all";
const DAY = 86_400_000;

function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / DAY);
}

function PaidForm({ policy, onDone }: { policy: InsurancePolicy; onDone: () => void }) {
  const [state, action, pending] = useActionState<PremiumPaidState, FormData>(markPremiumPaid, {});
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={action} className="space-y-3 rounded-2xl bg-raised p-4">
      <input type="hidden" name="policy" value={policy.id} />
      <div>
        <label className={labelClass} htmlFor="paid-on">Date paid</label>
        <input id="paid-on" name="paidOn" type="date" max={today} defaultValue={today} required className={fieldClass} />
      </div>
      <p className="text-xs text-muted">Moves the next due date on by one year and records it in the audit log.</p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || Boolean(state.ok)}>{pending ? "Saving…" : `Mark ${formatINR(policy.annualPremium)} paid`}</Button>
        {state.ok && <Button variant="ghost" size="sm" onClick={onDone}>Done</Button>}
      </div>
      {state.error && <p role="alert" className="text-sm text-down">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-up">{state.ok}</p>}
    </form>
  );
}

/** Upcoming premiums, cover by member, and the policy register with a detail panel. */
export function InsuranceBoard({ policies, openId }: { policies: InsurancePolicy[]; openId?: string }) {
  const [member, setMember] = useState(ALL);
  const [type, setType] = useState(ALL);
  // ?p=<id> (from search) opens that policy at once.
  const [open, setOpen] = useState<InsurancePolicy | null>(() => policies.find((p) => p.id === openId) ?? null);

  const members = useMemo(() => [...new Set(policies.map((p) => p.insuredName))].sort(), [policies]);
  const types = useMemo(() => [...new Set(policies.map((p) => p.type))].sort(), [policies]);
  const shown = policies
    .filter((p) => (member === ALL || p.insuredName === member) && (type === ALL || p.type === type))
    .sort((a, b) => (a.premiumDueDate || "9999").localeCompare(b.premiumDueDate || "9999"));
  const upcoming = shown.filter((p) => p.premiumDueDate && daysUntil(p.premiumDueDate) <= 90 && p.status !== "matured");

  const cover = new Map<string, number>();
  for (const p of policies) if (p.status === "active" || p.status === "grace") cover.set(p.insuredName, (cover.get(p.insuredName) ?? 0) + p.sumAssured);
  const coverRows = [...cover.entries()].sort((a, b) => b[1] - a[1]);
  const maxCover = coverRows[0]?.[1] ?? 0;

  const select = (label: string, value: string, set: (v: string) => void, opts: string[], render: (v: string) => string = (v) => v) => (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <select value={value} onChange={(e) => set(e.target.value)} className="h-9 rounded-xl border border-line bg-card px-3 text-sm text-ink focus:outline-none">
        <option value={ALL}>All</option>
        {opts.map((o) => <option key={o} value={o}>{render(o)}</option>)}
      </select>
    </label>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <h2 className="text-[17px] font-semibold text-ink">Premiums in the next 90 days</h2>
          {upcoming.length === 0 ? (
            <p className="py-6 text-sm text-muted">No premiums fall due in the next 90 days.</p>
          ) : (
            <ol className="mt-4 space-y-0">
              {upcoming.map((p) => {
                const d = daysUntil(p.premiumDueDate);
                const tone = d < 0 ? "bg-down" : d <= 15 ? "bg-amber-500" : "bg-brand-blue";
                return (
                  <li key={p.id} className="relative flex gap-4 pb-5 pl-1 last:pb-0">
                    <span className="flex flex-col items-center">
                      <span className={`mt-1.5 h-3 w-3 rounded-full ${tone}`} />
                      <span className="w-px flex-1 bg-line" />
                    </span>
                    <button type="button" onClick={() => setOpen(p)} className="flex min-w-0 flex-1 items-start justify-between gap-3 text-left">
                      <span className="min-w-0">
                        <span className="block text-xs font-medium text-muted">{formatDate(p.premiumDueDate)} · {d < 0 ? `${-d} days overdue` : d === 0 ? "today" : `in ${d} days`}</span>
                        <span className="block truncate text-[15px] font-semibold text-ink">{p.insuredName} · {p.insurer}</span>
                        <span className="block text-xs text-muted">{TYPE[p.type]} · {p.policyNo}</span>
                      </span>
                      <span className="shrink-0 text-right text-[15px] font-semibold tabular-nums text-ink">{formatCompactINR(p.annualPremium)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6">
          <h2 className="text-[17px] font-semibold text-ink">Cover by member</h2>
          {coverRows.length === 0 ? (
            <p className="py-6 text-sm text-muted">No active cover.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {coverRows.map(([name, v]) => (
                <li key={name}>
                  <button type="button" onClick={() => setMember(member === name ? ALL : name)} className="block w-full text-left">
                    <span className="flex justify-between text-sm">
                      <span className={`font-medium ${member === name ? "text-brand-blue" : "text-ink"}`}>{name}</span>
                      <span className="tabular-nums text-ink">{formatCompactINR(v)}</span>
                    </span>
                    <span className="mt-1.5 block h-2 rounded-full bg-raised">
                      <span className="block h-2 rounded-full bg-brand-blue" style={{ width: `${maxCover ? Math.max(4, (v / maxCover) * 100) : 0}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-xl3 bg-card shadow-card">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <h2 className="text-[17px] font-semibold text-ink">Policy register</h2>
          <div className="grid grid-cols-2 gap-3">
            {select("Member", member, setMember, members)}
            {select("Type", type, setType, types, (v) => TYPE[v as InsurancePolicy["type"]] ?? v)}
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="px-6 py-6 text-sm text-muted">No policies match.</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(p)} className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-raised sm:px-6">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink">{p.insuredName} · {p.insurer}</span>
                    <span className="block truncate text-xs text-muted">{TYPE[p.type]} · {p.policyNo} · premium {formatCompactINR(p.annualPremium)}{p.premiumDueDate ? ` due ${formatDate(p.premiumDueDate)}` : ""}</span>
                  </span>
                  <span className="hidden text-right tabular-nums sm:block">
                    <span className="block font-semibold text-ink">{formatCompactINR(p.sumAssured)}</span>
                    <span className="text-xs text-muted">cover</span>
                  </span>
                  <Badge tone={STATUS[p.status].tone} dot>{STATUS[p.status].label}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SidePanel open={open !== null} onClose={() => setOpen(null)} title={open ? `${open.insurer} · ${TYPE[open.type]}` : ""} description={open ? `Policy ${open.policyNo}` : undefined}>
        {open && (
          <div className="space-y-5">
            <dl className="divide-y divide-line rounded-2xl border border-line text-sm">
              {[
                ["Insured", open.insuredName],
                ["Cover", formatINR(open.sumAssured)],
                ["Annual premium", formatINR(open.annualPremium)],
                ["Next premium due", open.premiumDueDate ? formatDate(open.premiumDueDate) : "Not set"],
                ["Nominee", open.nominee || "Not recorded"],
                ["Status", STATUS[open.status].label],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-medium text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            {open.status !== "matured" && <PaidForm key={open.id} policy={open} onDone={() => setOpen(null)} />}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" href={`${ROUTES.documentVault}?q=${encodeURIComponent(open.policyNo)}`}>Policy documents</Button>
              <Button variant="ghost" size="sm" href={ROUTES.masters.insurancePolicies}>Edit in Master Data</Button>
            </div>
          </div>
        )}
      </SidePanel>
    </div>
  );
}
