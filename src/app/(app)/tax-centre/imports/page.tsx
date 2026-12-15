import type { Metadata } from "next";

import { Button, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { ImportCoveragePanel } from "@/components/tax/ImportCoveragePanel";
import { StatementImportsPanel } from "@/components/tax/StatementImportsPanel";
import { StatementUploadPanel } from "@/components/tax/StatementUploadPanel";
import { requireSession } from "@/server/auth/session";
import { getStatementFiles } from "@/server/data/brokerStatements";
import { listBrokerAccounts } from "@/server/data/brokers";
import { getImportCoverage } from "@/server/data/importCoverage";

/** Roles that may upload statements (same list as the upload route). */
const UPLOAD_ROLES = new Set(["family_admin", "accountant"]);

export const metadata: Metadata = { title: "Trade Import" };

export default async function TradeImportPage() {
  const { user } = await requireSession();
  const [files, coverage, accounts] = await Promise.all([getStatementFiles(), getImportCoverage(), listBrokerAccounts()]);
  const canUpload = UPLOAD_ROLES.has(user.role);
  const uploadAccounts = accounts
    .filter((a) => a.broker === "Angel One")
    .map((a) => ({ id: a.id, label: `${a.ownerName} · ${a.clientCode}`, clientCode: a.clientCode }))
    .sort((x, y) => x.label.localeCompare(y.label));
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="V J Desai Family · Operations"
        title="Trade Import"
        description="Angel contract notes, ledgers, trade reports and tax P&L statements for every member. Upload them here (or save them in the member's folder under Angel Reports); the office PC imports each file within two minutes, skips anything already imported, and builds the Tally vouchers for approval on Tally Sync."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" href={ROUTES.tallySync} leftIcon={<Icon name="sync" size={16} />}>
              Tally Sync
            </Button>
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

      {canUpload ? (
        <StatementUploadPanel accounts={uploadAccounts} />
      ) : (
        <p className="rounded-xl3 bg-card px-5 py-4 text-sm text-muted shadow-card">Uploading statements is open to the family admin and the accounts staff.</p>
      )}

      <ImportCoveragePanel coverage={coverage} />

      <StatementImportsPanel files={files} />
    </div>
  );
}
