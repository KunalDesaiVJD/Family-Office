"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { markAlertsSeen, unseenAlerts, type TriggeredAlert } from "@/app/(app)/broker-hub/alerts/actions";
import { Portal } from "@/components/ui/Portal";
import { ROUTES } from "@/config/routes";
import { useLive } from "@/lib/live/LiveProvider";

const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Pop-up for price alerts that went off: on any screen, as soon as the office
 * PC signals one, plus a system notification when this device allows it.
 * Also checks once on load, for alerts that went off while the portal was shut.
 */
export function AlertToaster() {
  const [shown, setShown] = useState<TriggeredAlert[]>([]);
  // The alerts page lists them already (and marks them seen).
  const onAlertsPage = usePathname() === ROUTES.alerts;

  const load = useCallback(async () => {
    const fresh = await unseenAlerts();
    setShown((old) => {
      const known = new Set(old.map((a) => a.id));
      const added = fresh.filter((a) => !known.has(a.id));
      if (added.length && typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState !== "visible") {
        for (const a of added) {
          try {
            new Notification("Price alert", { body: `${a.text}${a.price ? ` · now ${money(a.price)}` : ""}`, tag: a.id, icon: "/icons/icon-192.png" });
          } catch {
            // Some phones only allow notifications from a service worker; the pop-up still shows.
          }
        }
      }
      return [...added, ...old].slice(0, 3);
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useLive(["alerts"], () => void load());

  const dismiss = (ids: string[]) => {
    setShown((s) => s.filter((a) => !ids.includes(a.id)));
    void markAlertsSeen(ids);
  };

  if (shown.length === 0 || onAlertsPage) return null;
  return (
    <Portal>
      <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.5rem)] z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:w-96">
        {shown.map((a) => (
          <div key={a.id} role="alert" className="pointer-events-auto w-full animate-fade-up rounded-2xl bg-card p-4 shadow-2xl ring-1 ring-line">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-blue/15 text-brand-blue" aria-hidden>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Price alert</p>
                <p className="mt-0.5 text-sm font-semibold text-ink">{a.text}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {a.price ? `Last price ${money(a.price)}` : "Level reached"}
                  {a.at ? ` · ${new Date(a.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false })}` : ""}
                  {a.note ? ` · ${a.note}` : ""}
                </p>
                <div className="mt-3 flex gap-2">
                  <Link href={ROUTES.alerts} onClick={() => dismiss([a.id])} className="rounded-full bg-brand-blue px-3 py-1.5 text-[13px] font-medium text-white">
                    View alerts
                  </Link>
                  <button type="button" onClick={() => dismiss([a.id])} className="rounded-full px-3 py-1.5 text-[13px] font-medium text-muted ring-1 ring-line hover:text-ink">
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Portal>
  );
}
