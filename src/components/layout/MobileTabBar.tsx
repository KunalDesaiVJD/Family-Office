"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { mobileTabs } from "@/lib/nav";
import { Icon } from "@/components/icons";

interface MobileTabBarProps {
  onMoreClick: () => void;
}

const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** Bottom tab bar shown on phones and small tablets, like a native app. */
export function MobileTabBar({ onMoreClick }: MobileTabBarProps) {
  const pathname = usePathname();
  const itemClass = (active: boolean) =>
    `flex min-h-[3.5rem] flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors duration-200 ${
      active ? "text-brand-blue" : "text-muted hover:text-ink"
    }`;

  return (
    <nav
      aria-label="Primary"
      className="fw-glass fixed inset-x-0 bottom-0 z-40 border-t border-slate-900/[0.06] pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto flex max-w-lg">
        {mobileTabs.map((tab) => {
          const active = isActive(pathname, tab.href);
          return (
            <li key={tab.href} className="flex flex-1">
              <Link href={tab.href} className={itemClass(active)} aria-current={active ? "page" : undefined}>
                <Icon name={tab.icon} size={22} />
                {tab.label}
              </Link>
            </li>
          );
        })}
        <li className="flex flex-1">
          <button type="button" onClick={onMoreClick} className={itemClass(false)}>
            <Icon name="menu" size={22} />
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}
