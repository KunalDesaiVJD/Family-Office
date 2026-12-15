"use client";

import { useEffect, type ReactNode } from "react";

import { Icon } from "@/components/icons";
import { Portal } from "./Portal";

/**
 * A form or detail layer: a panel from the right on desktop and a bottom
 * sheet on the phone. Escape or the backdrop closes it.
 */
export function SidePanel({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex items-end justify-end md:items-stretch" role="dialog" aria-modal="true" aria-label={title}>
        <div className="absolute inset-0 animate-fade-in bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
        <aside className="relative z-10 flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-card shadow-float md:h-full md:max-h-none md:w-[440px] md:rounded-none md:rounded-l-3xl">
          <header className="flex items-start justify-between gap-3 border-b border-line px-5 pb-4 pt-5">
            <div className="min-w-0">
              <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-1.5 text-muted hover:bg-raised hover:text-ink" aria-label="Close">
              <Icon name="plus" size={18} className="rotate-45" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
        </aside>
      </div>
    </Portal>
  );
}
