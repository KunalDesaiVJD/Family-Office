import type { IconName } from "@/components/icons";
import { ROUTES } from "@/config/routes";

export interface NavItem {
  label: string;
  href: string;
  icon: IconName;
}

export interface NavSection {
  title: string;
  items: NavItem[];
  /** Render as a collapsible group — collapsed unless a child route is active. */
  collapsible?: boolean;
}

/** Primary navigation. Grouped for enterprise scannability. Paths come from
 * the shared ROUTES constants so there is a single source of truth.
 *
 * Bank Balances and AI Desk are deliberately NOT in the navigation — both are
 * out of scope for the current V J Desai Family version. Mutual Funds is
 * archived (feature flag off): its routes are gated and hidden from nav.
 * Insurance Vault is off the menu (Kunal, 15 Dec 2026): Watchlist takes its
 * place; policies stay reachable from Master Data and member pages. */
export const navSections: NavSection[] = [
  {
    title: "Overview",
    items: [{ label: "Dashboard", href: ROUTES.dashboard, icon: "dashboard" }],
  },
  {
    title: "Wealth",
    items: [
      { label: "Family Members", href: ROUTES.family, icon: "family" },
      { label: "Broker Hub", href: ROUTES.brokerHub, icon: "broker" },
      { label: "Funds Register", href: ROUTES.fundsRegister, icon: "cash" },
      { label: "Watchlist", href: ROUTES.watchlist, icon: "chart" },
    ],
  },
  {
    title: "Operations",
    items: [
      { label: "Trade Import", href: ROUTES.taxImports, icon: "download" },
      { label: "Tax Centre", href: ROUTES.taxCentre, icon: "tax" },
      { label: "Reconciliation Centre", href: ROUTES.reconciliation, icon: "sync" },
      { label: "Tally Sync", href: ROUTES.tallySync, icon: "tally" },
      { label: "Document Vault", href: ROUTES.documentVault, icon: "documents" },
      { label: "Workflow Centre", href: ROUTES.workflowCentre, icon: "workflow" },
    ],
  },
  {
    title: "Master Data",
    collapsible: true,
    items: [
      { label: "Family Members", href: ROUTES.masters.familyMembers, icon: "family" },
      { label: "Legal Entities", href: ROUTES.masters.legalEntities, icon: "shield" },
      { label: "PAN Mapping", href: ROUTES.masters.panMapping, icon: "admin" },
      { label: "Broker Accounts", href: ROUTES.masters.brokerAccounts, icon: "broker" },
      { label: "Demat Accounts", href: ROUTES.masters.dematAccounts, icon: "funds" },
      { label: "Insurance Policies", href: ROUTES.masters.insurancePolicies, icon: "insurance" },
      { label: "Tally Companies", href: ROUTES.masters.tallyCompanies, icon: "tally" },
      { label: "Document Categories", href: ROUTES.masters.documentCategories, icon: "documents" },
    ],
  },
  {
    title: "System",
    items: [
      { label: "Admin Settings", href: ROUTES.adminSettings, icon: "admin" },
      { label: "Control Panel", href: ROUTES.controlPanel, icon: "shield" },
    ],
  },
];

export const navItems: NavItem[] = navSections.flatMap((s) => s.items);

/** Phone bottom tab bar: the screens used most on the move. "More" opens the full menu. */
export const mobileTabs: NavItem[] = [
  { label: "Home", href: ROUTES.dashboard, icon: "dashboard" },
  { label: "Watchlist", href: ROUTES.brokerTrade, icon: "chart" },
  { label: "Portfolio", href: ROUTES.stockView, icon: "pie" },
  { label: "Funds", href: ROUTES.fundsRegister, icon: "cash" },
];

/** Title of the screen at `pathname`: the nav item with the longest matching path. */
export function screenTitle(pathname: string): string {
  let best: NavItem | undefined;
  for (const item of navSections.flatMap((s) => s.items)) {
    const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.label ?? "Family Wealth OS";
}
