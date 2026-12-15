import type { Metadata } from "next";

import { Button, Card, EmptyState, MetricCard, PageHeader } from "@/components/ui";
import { HarvestClient } from "@/components/tax/HarvestClient";
import { HarvestRisks, HarvestSettingsForm } from "@/components/tax/HarvestPanels";
import { ROUTES } from "@/config/routes";
import { formatINR } from "@/lib/format";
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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Tax Centre"
        title="Tax harvesting"
        description="Sell chosen lots today and buy them back on the next trading day, to set losses against gains or use the Rs 1,25,000 LTCG exemption. Worked out separately for each member's PAN, from our FIFO books."
        actions={
          <Button variant="outline" href={ROUTES.taxCentre}>
            Tax Centre
          </Button>
        }
      />

      {!data || data.plan.taxpayers.length === 0 ? (
        <EmptyState title="No holdings in the books yet" description="Import contract notes and trade reports, or enter opening positions, to see harvesting suggestions." />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label={`Family capital gains tax, ${data.financialYear}`} value={formatINR(data.plan.totals.before)} sublabel="On sales booked so far" emphasis />
            <MetricCard label="Tax saved this year" value={formatINR(data.plan.totals.taxSaved)} tone="positive" sublabel={`Tax after plan: ${formatINR(data.plan.totals.after)}`} />
            <MetricCard label="Future tax avoided" value={formatINR(data.plan.totals.futureTaxAvoided)} tone="positive" sublabel="From using the LTCG exemption" />
            <MetricCard label="Net benefit after charges" value={formatINR(data.plan.totals.netBenefit)} tone={data.plan.totals.netBenefit > 0 ? "positive" : "default"} sublabel={`Brokerage, STT and charges: ${formatINR(data.plan.totals.charges)}`} />
          </div>

          <Card>
            <HarvestSettingsForm settings={settings} />
          </Card>

          <HarvestClient plan={data.plan} buybacks={data.buybacks} sources={data.sources} query={query} />
        </>
      )}

      <HarvestRisks />
    </div>
  );
}
