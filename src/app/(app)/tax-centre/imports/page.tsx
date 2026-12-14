import type { Metadata } from "next";

import { Button, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { TradeImportClient } from "@/components/tax/TradeImportClient";
import { listImportBatches } from "@/server/data/portfolio";

export const metadata: Metadata = { title: "Historical Trade Import" };

export default async function TradeImportPage() {
  const batches = await listImportBatches();
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Operations"
        title="Historical Trade Import"
        description="Import broker trade books and contract notes to build the FIFO portfolio ledger. The Angel report importers are being built; uploaded batches will appear here."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" href={ROUTES.taxCentre} leftIcon={<Icon name="tax" size={16} />}>
              Tax Centre
            </Button>
            <Button variant="outline" href={ROUTES.reconciliation} leftIcon={<Icon name="sync" size={16} />}>
              Reconciliation Centre
            </Button>
            <Button variant="ghost" href={ROUTES.brokerHub} leftIcon={<Icon name="broker" size={16} />}>
              Broker Hub
            </Button>
          </div>
        }
      />

      <TradeImportClient batches={batches} />
    </div>
  );
}
