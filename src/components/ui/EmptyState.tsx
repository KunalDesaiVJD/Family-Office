import type { ReactNode } from "react";
import { Icon } from "@/components/icons";

export interface EmptyStateProps {
  title: string;
  description?: string;
  /** Optional custom icon; defaults to a neutral document glyph. */
  icon?: ReactNode;
  /** Optional action (button/link). */
  action?: ReactNode;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl2 bg-slate-50/70 px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-blue shadow-card">
        {icon ?? <Icon name="documents" size={22} />}
      </span>
      <h3 className="mt-4 text-[15px] font-semibold text-ink">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
