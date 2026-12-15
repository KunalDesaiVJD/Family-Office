"use client";

import { useEffect } from "react";

/** Registers the service worker so the portal installs and opens like an app. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Installation is optional; the portal works without it.
    });
  }, []);
  return null;
}
