"use client";

import { useState, type ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { MobileTabBar } from "./MobileTabBar";

interface AppShellProps {
  children: ReactNode;
}

/**
 * Application shell: fixed dark sidebar + sticky topbar + scrollable content.
 * Owns the mobile-drawer open state shared between Sidebar and Topbar.
 */
export function AppShell({ children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-surface">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <div className="lg:pl-64">
        <Topbar onMenuClick={() => setMobileOpen(true)} />
        {/* Bottom padding clears the phone tab bar and the home indicator. */}
        <main className="mx-auto w-full max-w-content px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>

      <MobileTabBar onMoreClick={() => setMobileOpen(true)} />
    </div>
  );
}
