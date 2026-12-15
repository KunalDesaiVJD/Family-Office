"use client";

import type { ReactNode } from "react";

export interface SegmentedOption<K extends string> {
  key: K;
  label: string;
  icon?: ReactNode;
}

export interface SegmentedControlProps<K extends string> {
  options: readonly SegmentedOption<K>[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel?: string;
}

/** Pill-style switch between views, with a raised white thumb on the active option. */
export function SegmentedControl<K extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<K>) {
  return (
    <div className="fw-strip max-w-full overflow-x-auto">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex gap-0.5 rounded-full bg-slate-900/[0.05] p-1"
      >
        {options.map((o) => {
          const active = o.key === value;
          return (
            <button
              key={o.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(o.key)}
              className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-[13px] font-medium transition duration-200 ease-smooth ${
                active
                  ? "bg-white text-ink shadow-[0_1px_3px_rgba(17,24,39,0.1),0_0_0_0.5px_rgba(17,24,39,0.05)]"
                  : "text-muted hover:text-ink"
              }`}
            >
              {o.icon}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
