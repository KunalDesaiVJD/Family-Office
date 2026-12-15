"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { mobileTabs, navSections } from "@/lib/nav";

// Every screen is rendered on the office PC, and each trip there crosses the
// tunnel (about half a second). So the main screens are fetched in the
// background, after the current one has loaded, and a click shows them at
// once from the browser's router cache. A live update or a saved form clears
// that cache, so the list is fetched again on a timer; screens already
// cached are skipped by the router itself, so a tick costs nothing then.
const DESKTOP_HREFS = navSections.filter((s) => s.title !== "Master Data").flatMap((s) => s.items.map((i) => i.href));
const PHONE_HREFS = mobileTabs.map((t) => t.href);
const START_DELAY_MS = 1_500;
const REFILL_MS = 45_000;

export function NavPrefetcher() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const save = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (save) return;
    const run = () => {
      if (document.visibilityState !== "visible") return;
      const phone = window.matchMedia("(max-width: 1023px)").matches;
      for (const href of phone ? PHONE_HREFS : DESKTOP_HREFS) {
        if (href !== pathname) router.prefetch(href, { kind: PrefetchKind.FULL });
      }
    };
    const first = setTimeout(run, START_DELAY_MS);
    const timer = setInterval(run, REFILL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [router, pathname]);

  return null;
}
