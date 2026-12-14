"use client";

import { useEffect, type ReactNode } from "react";

import { Portal } from "@/components/ui/Portal";

/** Phone bottom sheet that holds the order ticket, like a native trading app. */
export function OrderSheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <Portal>
      <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={title}>
        <div className="absolute inset-0 animate-fade-in bg-slate-950/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
        <div className="absolute inset-x-0 bottom-0 max-h-[92dvh] animate-sheet-up overflow-y-auto rounded-t-[28px] bg-card px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2.5 shadow-float">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted/30" aria-hidden />
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
            <button type="button" onClick={onClose} className="h-8 rounded-full px-3 text-sm font-medium text-brand-blue">
              Close
            </button>
          </div>
          {children}
        </div>
      </div>
    </Portal>
  );
}
