import type { Metadata } from "next";

import { Button, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { StatementImportsPanel } from "@/components/tax/StatementImportsPanel";
import { getStatementFiles } from "@/server/data/brokerStatements";

export const metadata: Metadata = { title: "Trade Import" };

export default async function TradeImportPage() {
  const files = await getStatementFiles();
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Operations"
        title="Trade Import"
        description="Angel contract notes, ledgers, trade reports and tax P&L statements, imported automatically by the office PC. Save a new statement in its member's folder under Angel Reports or Contract Notes and it appears here within two minutes; live fills arrive from Angel every five minutes."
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

      <StatementImportsPanel files={files} />
    </div>
  );
}
