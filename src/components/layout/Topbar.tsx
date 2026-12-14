"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { screenTitle } from "@/lib/nav";
import { useAuth } from "@/auth/AuthContext";
import { signOut } from "@/app/login/actions";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { MarketClock } from "./MarketClock";

interface TopbarProps {
  onMenuClick: () => void;
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/**
 * Sticky application top bar. The menu button toggles the sidebar on mobile.
 * User / tenant come from the signed-in session; search / notifications are
 * presentational placeholders for now.
 */
export function Topbar({ onMenuClick }: TopbarProps) {
  const { session, roleLabel } = useAuth();
  const tenantName = session.tenant.name;
  const userName = session.user.name;
  const userInitials = initialsOf(userName);
  const title = screenTitle(usePathname());
  // Like a native large-title screen: the small bar title fades in once the
  // page's own large title has scrolled away.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 72);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fw-glass sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-3 border-b border-line px-4 pt-[env(safe-area-inset-top)] sm:px-8 lg:px-12">
      {/* Phones: app-style bar with the screen title in the middle */}
      <button
        onClick={onMenuClick}
        className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-gradient-to-br from-brand-blue to-brand-green text-white shadow-sm lg:hidden"
        aria-label="Open menu"
      >
        <Icon name="shield" size={18} />
      </button>
      <p className={`pointer-events-none absolute inset-x-16 bottom-0 flex h-16 items-center justify-center truncate text-[17px] font-semibold tracking-[-0.01em] text-ink transition-opacity duration-300 sm:hidden ${
          scrolled ? "opacity-100" : "opacity-0"
        }`}>
        {title}
      </p>

      {/* Search */}
      <div className="relative hidden max-w-md flex-1 sm:block">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
          <Icon name="search" size={16} />
        </span>
        <input
          type="text"
          disabled
          placeholder="Search members, accounts, exceptions…"
          className="h-9 w-full rounded-full border-0 bg-slate-900/[0.045] pl-9 pr-4 text-sm text-ink placeholder:text-slate-400 focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-blue/15"
        />
      </div>

      <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
        {/* Tenant switcher (single tenant today; SaaS-ready) */}
        <button className="hidden h-9 items-center gap-2 rounded-full bg-card px-2 pr-3 text-[13px] font-medium text-ink ring-1 ring-line transition-colors hover:bg-raised md:flex">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-navy text-[10px] font-semibold text-white">
            {initialsOf(tenantName)}
          </span>
          <span className="max-w-[9rem] truncate">{tenantName}</span>
          <Icon name="chevronDown" size={14} className="text-muted" />
        </button>

        {/* India time and market state */}
        <span className="hidden xl:block">
          <MarketClock />
        </span>

        <ThemeToggle />

        {/* Notifications */}
        <button
          className="relative hidden h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-slate-900/[0.05] hover:text-ink sm:flex"
          aria-label="Notifications"
        >
          <Icon name="bell" size={18} />
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand-green ring-2 ring-card" />
        </button>

        {/* User */}
        <div className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-brand-navy to-brand-royal text-xs font-semibold text-white ring-2 ring-card">
            {userInitials}
          </span>
          <div className="hidden leading-tight sm:block">
            <p className="text-[13px] font-medium text-ink">{userName}</p>
            <p className="text-[11px] text-muted">{roleLabel}</p>
          </div>
        </div>

        <form action={signOut} className="hidden sm:block">
          <button
            type="submit"
            className="flex h-9 items-center rounded-full px-3 text-[13px] font-medium text-muted transition-colors hover:bg-slate-900/[0.05] hover:text-ink"
          >
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
