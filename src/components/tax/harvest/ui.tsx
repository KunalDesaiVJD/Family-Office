// Small building blocks shared by the tax harvesting screen.
import type { ReactNode } from "react";

import { formatINR } from "@/lib/format";

export const money = (n: number) => formatINR(Math.round(n));
export const signed = (n: number) => (Math.abs(n) < 0.5 ? formatINR(0) : `${n > 0 ? "+" : "−"}${formatINR(Math.abs(Math.round(n)))}`);
export const toneOf = (n: number) => (n > 0.5 ? "text-up" : n < -0.5 ? "text-down" : "text-muted");
export const fieldCls = "h-10 w-full rounded-xl border border-line bg-raised px-3 text-sm text-ink tabular-nums focus:border-brand-blue focus:outline-none";

/** A label over a figure, figures never wrap. */
export function Stat({ label, value, tone = "text-ink", sub, size = "md" }: { label: string; value: ReactNode; tone?: string; sub?: ReactNode; size?: "md" | "lg" | "xl" }) {
  const cls = size === "xl" ? "text-[28px] sm:text-[34px] leading-none" : size === "lg" ? "text-xl" : "text-[15px]";
  return (
    <div className="min-w-0">
      <div className="text-[12px] font-medium text-muted">{label}</div>
      <div className={`mt-1 whitespace-nowrap font-semibold tabular-nums ${cls} ${tone}`}>{value}</div>
      {sub && <div className="mt-1 text-[12px] text-muted">{sub}</div>}
    </div>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "up" | "down" | "amber" | "blue" }) {
  const t = {
    neutral: "bg-raised text-muted",
    up: "bg-emerald-500/15 text-up",
    down: "bg-red-500/15 text-down",
    amber: "bg-amber-500/15 text-amber-500",
    blue: "bg-brand-blue/15 text-brand-blue",
  }[tone];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${t}`}>{children}</span>;
}

/** How much of the Rs 1,25,000 exemption is used. */
export function ExemptionBar({ used, total }: { used: number; total: number }) {
  const pct = Math.max(0, Math.min(100, (used / total) * 100));
  return (
    <div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
        <span>Exemption used {money(used)}</span>
        <span>{money(total - used)} left</span>
      </div>
    </div>
  );
}

export function Section({ title, sub, action, children, id }: { title: string; sub?: string; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 rounded-2xl bg-card shadow-card">
      <header className="flex flex-wrap items-end justify-between gap-3 px-5 pb-3 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
          {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
