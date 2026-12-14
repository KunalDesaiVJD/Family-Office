"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { navSections } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { signOut } from "@/app/login/actions";

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const pathname = usePathname();
  // Collapsible groups keep the panel short. Untouched groups follow the route:
  // collapsed unless one of their pages is open.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 animate-fade-in bg-slate-950/40 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-x-0 bottom-0 z-50 flex h-[88dvh] flex-col rounded-t-[28px] bg-gradient-to-b from-sidebar-top via-sidebar-mid to-sidebar-bottom pb-[env(safe-area-inset-bottom)] text-sidebar-text transition-transform duration-[420ms] ease-smooth lg:inset-y-0 lg:left-0 lg:right-auto lg:h-auto lg:w-64 lg:translate-y-0 lg:rounded-none lg:shadow-sidebar ${
          mobileOpen ? "translate-y-0 shadow-sidebar" : "translate-y-full"
        }`}
      >
        {/* Sheet grabber and close (phones) */}
        <div className="flex items-center justify-between px-4 pt-2.5 lg:hidden">
          <span className="w-9" />
          <span className="h-1 w-10 rounded-full bg-white/25" aria-hidden="true" />
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-sidebar-text/80"
            aria-label="Close menu"
          >
            <Icon name="plus" size={18} className="rotate-45" />
          </button>
        </div>
        {/* Brand */}
        <div className="flex h-16 items-center gap-3 px-6 lg:h-[72px]">
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-br from-brand-blue to-brand-green text-white shadow-[0_4px_14px_-4px_rgba(37,99,235,0.6)] ring-1 ring-inset ring-white/20">
            <Icon name="shield" size={18} />
          </span>
          <div className="leading-tight">
            <p className="text-[15px] font-semibold tracking-[-0.01em] text-white">Family Wealth OS</p>
            <p className="mt-0.5 text-[11px] text-sidebar-text/45">
              Wealth Command Centre
            </p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
          {navSections.map((section) => {
            const hasActiveChild = section.items.some((i) => isActive(pathname, i.href));
            const expanded = section.collapsible
              ? (toggled[section.title] ?? hasActiveChild)
              : true;
            const sectionId = `nav-${section.title.replace(/\s+/g, "-").toLowerCase()}`;

            return (
              <div key={section.title} className="mb-6">
                {section.collapsible ? (
                  <button
                    type="button"
                    onClick={() =>
                      setToggled((prev) => ({ ...prev, [section.title]: !expanded }))
                    }
                    aria-expanded={expanded}
                    aria-controls={sectionId}
                    className="flex w-full items-center justify-between rounded-lg px-3 pb-2 pt-1 text-[12px] font-medium text-sidebar-text/40 transition-colors hover:text-sidebar-text/70"
                  >
                    <span className="flex items-center gap-2">
                      {section.title}
                      {!expanded && (
                        <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-sidebar-text/60">
                          {section.items.length}
                        </span>
                      )}
                    </span>
                    <span className={`transition-transform duration-300 ease-smooth ${expanded ? "rotate-180" : ""}`}>
                      <Icon name="chevronDown" size={14} />
                    </span>
                  </button>
                ) : (
                  <p className="px-3 pb-2 text-[12px] font-medium text-sidebar-text/40">
                    {section.title}
                  </p>
                )}

                {expanded && (
                  <ul id={sectionId} className="animate-fade-in space-y-0.5">
                    {section.items.map((item) => {
                      const active = isActive(pathname, item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={onClose}
                            className={`group relative flex min-h-[44px] items-center gap-3 rounded-[10px] px-3 py-[7px] text-[14px] transition-colors duration-200 lg:min-h-0 ${
                              active
                                ? "bg-white/[0.09] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                                : "text-sidebar-text/65 hover:bg-white/[0.05] hover:text-white"
                            }`}
                          >
                            <span
                              className={
                                active
                                  ? "text-brand-green"
                                  : "text-sidebar-text/50 group-hover:text-sidebar-text"
                              }
                            >
                              <Icon name={item.icon} size={18} />
                            </span>
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        {/* Tenant footer */}
        <div className="p-3">
          <div className="flex items-center gap-3 rounded-2xl bg-white/[0.05] px-3 py-3 ring-1 ring-inset ring-white/[0.06]">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-navy text-xs font-semibold text-white ring-1 ring-white/15">
              VJ
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium text-white">
                V J Desai Family
              </p>
              <p className="text-[11px] text-sidebar-text/50">
                Family plan · 1 tenant
              </p>
            </div>
            <form action={signOut} className="lg:hidden">
              <button
                type="submit"
                className="h-9 rounded-full bg-white/10 px-3.5 text-[13px] font-medium text-white"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}
