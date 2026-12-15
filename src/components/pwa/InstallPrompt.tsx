"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";

/** Chrome's install event (not yet in the DOM typings). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "fwos.install.dismissedAt";
const DISMISS_DAYS = 14;

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Offers "Install app" on Android Chrome (and desktop Chrome/Edge) when the
 * portal is open in a browser tab, so it runs full screen from the home
 * screen like a native app, without the address bar. Hidden once installed,
 * and for two weeks after "Not now".
 */
export function InstallPrompt() {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (window.matchMedia("(display-mode: standalone)").matches) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      if (!recentlyDismissed()) setEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!event) return null;

  const install = async () => {
    await event.prompt();
    await event.userChoice.catch(() => null);
    setEvent(null);
  };
  const later = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Private mode: hidden for this visit only.
    }
    setEvent(null);
  };

  return (
    <div
      role="dialog"
      aria-label="Install the app"
      className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-50 flex items-center gap-3 rounded-2xl bg-card p-3 shadow-float ring-1 ring-line lg:bottom-6 lg:left-auto lg:right-6 lg:w-[380px]"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-gradient-to-br from-brand-blue to-brand-green text-white">
        <Icon name="shield" size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-ink">Install Wealth OS</span>
        <span className="block text-[12px] leading-snug text-muted">Opens full screen from your home screen, like an app.</span>
      </span>
      <button type="button" onClick={later} className="h-11 shrink-0 rounded-full px-3 text-[13px] font-medium text-muted hover:text-ink">
        Not now
      </button>
      <button type="button" onClick={() => void install()} className="h-11 shrink-0 rounded-full bg-brand-blue px-4 text-[13px] font-semibold text-white">
        Install
      </button>
    </div>
  );
}
