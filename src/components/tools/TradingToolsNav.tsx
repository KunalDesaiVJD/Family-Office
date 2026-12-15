import Link from "next/link";

import { ROUTES } from "@/config/routes";

const TOOLS = [
  { href: ROUTES.brokerTrade, label: "Trade" },
  { href: ROUTES.watchlist, label: "Watchlist" },
  { href: ROUTES.stockView, label: "Stock View" },
  { href: ROUTES.optionChain, label: "Option Chain" },
  { href: ROUTES.marketMovers, label: "F&O Movers" },
  { href: ROUTES.gtt, label: "GTT Orders" },
  { href: ROUTES.alerts, label: "Price Alerts" },
  { href: ROUTES.baskets, label: "Baskets" },
  { href: ROUTES.killSwitch, label: "Kill Switch" },
] as const;

/** Tab strip linking the trading tools under Broker Hub. */
export function TradingToolsNav({ active }: { active: (typeof TOOLS)[number]["href"] }) {
  return (
    <nav aria-label="Trading tools" className="fw-strip -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:-mx-1 sm:px-1">
      {TOOLS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === active ? "page" : undefined}
          className={`flex min-h-[40px] shrink-0 items-center whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors ${
            t.href === active ? "bg-brand-navy text-white" : "text-muted hover:bg-slate-100 hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
