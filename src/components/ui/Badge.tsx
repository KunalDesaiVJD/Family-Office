import type { ReactNode } from "react";

export type BadgeTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger"
  | "brand";

export interface BadgeProps {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
  /** Show a small leading status dot. */
  dot?: boolean;
}

const toneStyles: Record<BadgeTone, string> = {
  neutral: "bg-slate-500/[0.08] text-muted",
  info: "bg-brand-blue/[0.08] text-brand-royal dark:bg-brand-blue/20 dark:text-blue-300",
  success: "bg-emerald-500/10 text-emerald-700",
  warning: "bg-amber-500/[0.12] text-amber-700",
  danger: "bg-red-500/10 text-red-600",
  brand: "bg-brand-navy/[0.06] text-brand-navy dark:bg-white/[0.08] dark:text-blue-100",
};

const dotStyles: Record<BadgeTone, string> = {
  neutral: "bg-slate-400",
  info: "bg-brand-blue",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  brand: "bg-brand-navy dark:bg-blue-300",
};

export function Badge({
  children,
  tone = "neutral",
  className = "",
  dot = false,
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-[3px] text-[12px] font-medium leading-4 ${toneStyles[tone]} ${className}`}
    >
      {dot && (
        <span className={`h-1.5 w-1.5 rounded-full ${dotStyles[tone]}`} />
      )}
      {children}
    </span>
  );
}
