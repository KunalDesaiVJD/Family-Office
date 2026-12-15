import type { ReactNode } from "react";

import { SectionNav } from "@/components/system/SectionNav";
import { isFeatureEnabled } from "@/config/features";
import { ROUTES } from "@/config/routes";

const M = ROUTES.masters;

/** Master Data is one screen: record types on the left, the chosen register beside it. */
export default function MastersLayout({ children }: { children: ReactNode }) {
  const items = [
    { href: M.familyMembers, label: "Family members" },
    { href: M.panMapping, label: "PAN mapping" },
    { href: M.legalEntities, label: "Legal entities" },
    { href: M.brokerAccounts, label: "Angel accounts" },
    { href: M.dematAccounts, label: "Demat accounts" },
    { href: M.insurancePolicies, label: "Insurance policies" },
    { href: M.tallyCompanies, label: "Tally companies" },
    { href: M.documentCategories, label: "Document categories" },
    ...(isFeatureEnabled("mutualFunds") ? [{ href: M.mutualFundFolios, label: "Mutual fund folios" }] : []),
  ];
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
      <SectionNav title="Master Data" items={items} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
