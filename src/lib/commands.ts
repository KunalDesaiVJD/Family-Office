import type { IconName } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { navSections } from "./nav";

export interface PageCommand {
  label: string;
  href: string;
  icon: IconName;
  /** Extra words people may type for it. */
  keywords?: string;
  /** Two-key shortcut: "g" then this key. */
  key?: string;
}

/** Broker Hub sub-pages: not in the sidebar, but reachable from search. */
const brokerPages: PageCommand[] = [
  { label: "Trade (terminal and chart)", href: ROUTES.brokerTrade, icon: "chart", keywords: "terminal buy sell order ticket market", key: "t" },
  { label: "Watchlist", href: ROUTES.watchlist, icon: "chart", keywords: "watchlist market watch prices", key: "w" },
  { label: "Portfolio (family holdings)", href: ROUTES.stockView, icon: "pie", keywords: "holdings stock view shares", key: "p" },
  { label: "Orders", href: ROUTES.orders, icon: "workflow", keywords: "order book trades rejected pending", key: "o" },
  { label: "Account statements (ledger)", href: ROUTES.ledger, icon: "cash", keywords: "ledger statement balance", key: "l" },
  { label: "Option chain", href: ROUTES.optionChain, icon: "chart", keywords: "options calls puts f&o" },
  { label: "Market movers", href: ROUTES.marketMovers, icon: "chart", keywords: "gainers losers f&o oi" },
  { label: "GTT orders", href: ROUTES.gtt, icon: "workflow", keywords: "good till triggered stop loss target" },
  { label: "Price alerts", href: ROUTES.alerts, icon: "bell", keywords: "alert notify target level", key: "a" },
  { label: "Baskets", href: ROUTES.baskets, icon: "workflow", keywords: "basket multi order" },
  { label: "Kill switch", href: ROUTES.killSwitch, icon: "shield", keywords: "halt stop trading" },
];

const shortcutFor: Record<string, string> = {
  [ROUTES.dashboard]: "d",
  [ROUTES.family]: "m",
  [ROUTES.fundsRegister]: "f",
  [ROUTES.insuranceVault]: "i",
  [ROUTES.taxCentre]: "t",
  [ROUTES.reconciliation]: "r",
  [ROUTES.documentVault]: "v",
};

/** Every screen the palette can open, sidebar screens first. */
export const pageCommands: PageCommand[] = [
  ...navSections.flatMap((section) =>
    section.items.map((item) => ({
      // Master Data repeats some names ("Family Members"), so say which list it is.
      label: section.collapsible ? `${section.title}: ${item.label}` : item.label,
      href: item.href,
      icon: item.icon,
      keywords: section.title,
      key: shortcutFor[item.href],
    })),
  ),
  ...brokerPages,
];

/** The "g then key" jumps, for the shortcut list and the key handler. */
export const goShortcuts: PageCommand[] = pageCommands.filter((c) => c.key);

/** Case-insensitive match on the label and keywords: every typed word must appear. */
export function matchCommand(c: PageCommand, query: string): boolean {
  const hay = `${c.label} ${c.keywords ?? ""}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
