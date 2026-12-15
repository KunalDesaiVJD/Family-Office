import type { Metadata } from "next";

import { Button, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { TaxCentreClient, type TaxTab } from "@/components/tax/TaxCentreClient";
import { BrokerPnlPanel } from "@/components/tax/BrokerPnlPanel";
import { getPortfolioData, listImportBatches } from "@/server/data/portfolio";
import { getPnlStatements } from "@/server/data/brokerStatements";
import { buildTaxView, parseTaxParams } from "@/lib/tax/taxView";

export const metadata: Metadata = { title: "Tax Centre" };

export default async function TaxCentrePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ ledger, trades }, batches, angelPnl, sp] = await Promise.all([
    getPortfolioData(),
    listImportBatches(),
    getPnlStatements(),
    searchParams,
  ]);
  const { filters, limit } = parseTaxParams(sp);
  // The year defaults to the latest one with a sale; "all" shows every year.
  if (!sp.fy) {
    const latest = ledger.closedLots.map((l) => l.financialYear).sort().at(-1);
    if (latest) filters.fy = latest;
  }
  const tabs: TaxTab[] = ["summary", "realised", "unrealised", "lots", "trades", "reports"];
  const tab = tabs.find((t) => t === sp.tab) ?? "summary";
  const view = buildTaxView(
    { closedLots: ledger.closedLots, openLots: ledger.openLots, holdings: ledger.accountHoldings, trades },
    filters,
    limit,
  );
  const pendingReview = batches
    .filter((b) => b.status === "awaiting_review" || b.status === "validated")
    .reduce((sum, b) => sum + Math.max(b.invalidRows + b.duplicateRows, b.totalRows - b.importedRows), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="V J Desai Family · Operations"
        title="Tax Centre"
        description="FIFO capital gains for every member and PAN: STCG and LTCG on equity, intraday as speculative, F&O as business income."
        actions={
          <>
            <Button href={ROUTES.taxHarvesting} leftIcon={<Icon name="tax" size={16} />}>
              Tax harvesting
            </Button>
            <Button variant="outline" href={ROUTES.taxImports} leftIcon={<Icon name="download" size={16} />}>
              Import trades
            </Button>
            <Button variant="outline" href={ROUTES.reconciliation} leftIcon={<Icon name="sync" size={16} />}>
              Reconciliation
            </Button>
          </>
        }
      />

      <TaxCentreClient tab={tab} view={view} filters={filters} batches={batches} pendingReview={pendingReview} />

      {tab === "summary" && <BrokerPnlPanel statements={angelPnl.statements} realised={angelPnl.realised} dividends={angelPnl.dividends} />}
    </div>
  );
}
