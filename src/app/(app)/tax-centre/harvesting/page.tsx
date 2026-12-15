import type { Metadata } from "next";

import { EmptyState, PageHeader } from "@/components/ui";
import { HarvestWorkspace } from "@/components/tax/harvest/HarvestWorkspace";
import { requireSession } from "@/server/auth/session";
import { getHarvestData, parseHarvestSettings } from "@/server/data/harvest";

export const metadata: Metadata = { title: "Tax Harvesting" };

export default async function HarvestingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession();
  const sp = await searchParams;
  const settings = parseHarvestSettings(sp);
  const data = await getHarvestData(settings);
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") query[k] = v;

  if (!data || data.plan.taxpayers.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Tax Centre" title="Tax harvesting" description="Sell today, buy back on the next trading day, to set losses against gains and use each member's ₹1,25,000 LTCG exemption." />
        <EmptyState title="No holdings in the books yet" description="Import Angel's tax P&L statement, contract notes or trade reports to see harvesting actions." />
      </div>
    );
  }

  return <HarvestWorkspace plan={data.plan} buybacks={data.buybacks} sources={data.sources} settings={settings} query={query} financialYear={data.financialYear} />;
}
