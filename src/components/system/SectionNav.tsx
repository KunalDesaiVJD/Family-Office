"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface SectionNavItem {
  href: string;
  label: string;
  hint?: string;
}

/**
 * Sub-navigation for a group of related screens: a left list on desktop and
 * a scrolling chip row on the phone. The current screen is highlighted.
 */
export function SectionNav({ title, items }: { title: string; items: SectionNavItem[] }) {
  const path = usePathname();
  const active = (href: string) => path === href.split("#")[0] || path.startsWith(`${href.split("#")[0]}/`);
  return (
    <nav aria-label={title} className="lg:sticky lg:top-24 lg:self-start">
      <p className="mb-2 hidden px-3 text-xs font-medium uppercase tracking-wide text-muted lg:block">{title}</p>
      <ul className="fw-strip -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0">
        {items.map((it) => (
          <li key={it.href} className="shrink-0">
            <Link
              href={it.href}
              prefetch={false}
              className={`block rounded-full px-3 py-1.5 text-[13px] font-medium transition lg:rounded-xl lg:py-2 lg:text-sm ${
                active(it.href) ? "bg-brand-blue text-white lg:bg-brand-blue/10 lg:text-brand-blue" : "bg-raised text-muted hover:text-ink lg:bg-transparent"
              }`}
            >
              {it.label}
              {it.hint && <span className="ml-1.5 hidden text-xs opacity-70 lg:inline">{it.hint}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
