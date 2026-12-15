"use client";

import { useEffect, useState } from "react";

type State = "unsupported" | "default" | "granted" | "denied";

/** Lets this browser show a system notification when an alert goes off (while the portal is open). */
export function NotifyToggle() {
  const [state, setState] = useState<State>("unsupported");
  useEffect(() => {
    if (typeof Notification !== "undefined") setState(Notification.permission as State);
  }, []);

  if (state === "unsupported") return null;
  if (state === "granted") return <span className="text-[13px] text-muted">Notifications on for this device</span>;
  if (state === "denied") return <span className="text-[13px] text-muted">Notifications blocked in this browser&apos;s settings</span>;
  return (
    <button
      type="button"
      onClick={async () => setState((await Notification.requestPermission()) as State)}
      className="h-9 rounded-full px-4 text-[13px] font-medium text-ink ring-1 ring-line hover:bg-raised"
    >
      Notify me on this device
    </button>
  );
}
