import type { ReactNode } from "react";
import Link from "next/link";

export type MetricTone = "default" | "positive" | "negative" | "warning";
export type DeltaDirection = "up" | "down" | "flat";

export interface MetricCardProps {
  label: string;
  value: string;
  sublabel?: string;
  delta?: {
    value: string;
    direction: DeltaDirection;
  };
  tone?: MetricTone;
  icon?: ReactNode;
  /** Larger value + tone accent bar, for primary KPIs. */
  emphasis?: boolean;
  /** Renders the card as a link to a module. */
  href?: string;
  /** Optional footer content below a divider. */
  footer?: ReactNode;
}

const accentByTone: Record<MetricTone, string> = {
  default: "text-brand-blue bg-brand-blue/[0.07]",
  positive: "text-emerald-600 bg-emerald-500/10",
  negative: "text-red-600 bg-red-500/10",
  warning: "text-amber-600 bg-amber-500/[0.12]",
};

const dotByTone: Record<MetricTone, string> = {
  default: "bg-brand-blue",
  positive: "bg-emerald-500",
  negative: "bg-red-500",
  warning: "bg-amber-500",
};

const deltaStyles: Record<DeltaDirection, string> = {
  up: "text-emerald-600 bg-emerald-500/10",
  down: "text-red-600 bg-red-500/10",
  flat: "text-muted bg-slate-500/[0.08]",
};

const deltaGlyph: Record<DeltaDirection, string> = {
  up: "↑",
  down: "↓",
  flat: "→",
};

/** Compact executive KPI card, with an optional emphasis treatment. */
export function MetricCard({
  label,
  value,
  sublabel,
  delta,
  tone = "default",
  icon,
  emphasis = false,
  href,
  footer,
}: MetricCardProps) {
  const interactive = href
    ? "transition duration-300 ease-smooth hover:-translate-y-0.5 hover:shadow-soft"
    : "";

  const content = (
    <div
      className={`relative flex h-full flex-col rounded-[18px] bg-white p-4 shadow-card sm:rounded-xl2 sm:p-6 ${interactive}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-2 min-w-0 text-[12px] font-medium leading-4 text-muted sm:text-[13px] sm:leading-5">
          {emphasis && (
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotByTone[tone]}`} aria-hidden="true" />
          )}
          {label}
        </p>
        {icon && (
          <span
            className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-full sm:flex ${accentByTone[tone]}`}
          >
            {icon}
          </span>
        )}
      </div>
      <p
        className={`mt-2.5 break-words font-semibold sm:mt-4 tabular-nums tracking-[-0.025em] text-ink ${
          emphasis
            ? "text-[1.5rem] leading-8 sm:text-[clamp(1.5rem,2.1vw,2rem)] sm:leading-10"
            : "text-[1.375rem] leading-7 sm:text-[clamp(1.25rem,1.9vw,1.75rem)] sm:leading-9"
        }`}
      >
        {value}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {delta && (
          <span
            className={`rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums ${deltaStyles[delta.direction]}`}
          >
            {deltaGlyph[delta.direction]} {delta.value}
          </span>
        )}
        {sublabel && <span className="text-[12px] leading-4 text-muted sm:text-[13px]">{sublabel}</span>}
      </div>
      {footer && (
        <div className="mt-4 border-t border-slate-100 pt-3 text-[12px] text-muted">
          {footer}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {content}
      </Link>
    );
  }
  return content;
}
