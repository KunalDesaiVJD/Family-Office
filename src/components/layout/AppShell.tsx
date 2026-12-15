"use client";

import { useState, type ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { MobileTabBar } from "./MobileTabBar";
import { CommandPalette } from "./CommandPalette";
import { AlertToaster } from "@/components/alerts/AlertToaster";

interface AppShellProps {
  children: ReactNode;
}

/**
 * Application shell: fixed dark sidebar + sticky topbar + scrollable content.
 * Owns the mobile-drawer open state shared between Sidebar and Topbar.
 */
export function AppShell({ children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <div className="min-h-screen bg-surface">
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      <div className="lg:pl-64">
        <Topbar onMenuClick={() => setMobileOpen(true)} onSearchClick={() => setSearchOpen(true)} />
        {/* Bottom padding clears the phone tab bar and the home indicator. */}
        <main className="mx-auto w-full max-w-content px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-7 sm:px-8 lg:px-12 lg:pb-16 lg:pt-10">
          <div className="animate-fade-up">{children}</div>
        </main>
      </div>

      <MobileTabBar onMoreClick={() => setMobileOpen(true)} />
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <AlertToaster />
    </div>
  );
}
