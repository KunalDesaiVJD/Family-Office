import type { Metadata } from "next";
import { PageHeader, MetricCard, Card, Button } from "@/components/ui";
import { Icon } from "@/components/icons";
import {
  AllocationPanel,
  BrokerOverview,
  ExceptionsPreview,
  TallyStatus,
  PremiumsDue,
  DocumentsPreview,
} from "@/components/dashboard";
import {
  formatCompactINR,
  formatINR,
  formatDate,
  formatDateTime,
} from "@/lib/format";
import { getConnectorHealth } from "@/lib/brokerStatus";
import { ConnectorStatusBanner } from "@/components/broker/ConnectorStatusBanner";
import { ROUTES } from "@/config/routes";
import { isDatabaseConfigured } from "@/server/db";
import { getDashboardData } from "@/server/data/dashboard";
import { getPortfolioData, getReconciliation, listImportBatches } from "@/server/data/portfolio";

const importStatusLabel: Record<string, string> = {
  uploaded: "Uploaded",
  validating: "Validating",
  validated: "Validated",
  awaiting_review: "Awaiting Review",
  imported: "Imported",
  partially_imported: "Partially Imported",
  rejected: "Rejected",
  failed: "Failed",
};

export const metadata: Metadata = { title: "Dashboard" };

function SectionHeading({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="mb-5">
      <h2 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-ink">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
    </div>
  );
}

export default async function DashboardPage() {
  const [d, { ledger }, recon, batches] = await Promise.all([
    getDashboardData(),
    getPortfolioData(),
    getReconciliation(),
    listImportBatches(),
  ]);
  const m = d.metrics;
  const health = getConnectorHealth({
    databaseConnected: isDatabaseConfigured(),
    accountCount: d.brokerAccounts.length,
    lastSyncedAt: d.lastSyncedAt,
  });

  // Investment-ledger figures computed from the internal FIFO engine.
  const ledgerEquity = ledger.accountHoldings.reduce(
    (sum, h) => sum + (h.marketValue ?? h.investedValue),
    0,
  );
  const realisedGain = ledger.realisedGain.realisedGain;
  const unrealisedGain = ledger.unrealisedGain.total;
  const openReconExceptions = recon.exceptions.filter(
    (e) => e.status !== "Resolved" && e.status !== "Ignored",
  ).length;
  const lastImport = [...batches].sort((a, b) =>
    b.uploadedAt.localeCompare(a.uploadedAt),
  )[0];

  return (
    <div className="space-y-12">
      <PageHeader
        eyebrow="V J Desai Family · Command Centre"
        title="Consolidated Dashboard"
        description="A single, institution-grade view of the family's wealth across brokers, funds, Tally, insurance and operations."
        actions={
          <>
            <Button variant="outline" size="md" leftIcon={<Icon name="download" size={16} />}>
              Export
            </Button>
            <Button variant="primary" size="md" leftIcon={<Icon name="sync" size={16} />}>
              Sync all
            </Button>
          </>
        }
      />

      <ConnectorStatusBanner health={health} />

      {/* Tier 1 — net worth hero + allocation */}
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-[12px] font-medium text-muted">
                Consolidated Net Worth
              </p>
              <p className="mt-3 text-display font-semibold tabular-nums text-ink sm:text-display-lg">
                {formatCompactINR(m.consolidatedNetWorth)}
              </p>
              <p className="mt-3 text-sm text-muted">Listed equity plus broker cash across {d.brokerAccounts.length} broker accounts.</p>
            </div>
            <div className="rounded-2xl bg-slate-900/[0.035] px-5 py-4 sm:text-right">
              <p className="text-xs text-muted">Full amount</p>
              <p className="mt-1 text-sm font-medium text-ink tabular-nums">
                {formatINR(m.consolidatedNetWorth)}
              </p>
              <p className="mt-2 text-xs text-muted">{d.lastSyncedAt ? `As of ${formatDateTime(d.lastSyncedAt)}` : "No sync recorded yet"}</p>
            </div>
          </div>
        </Card>

        <Card title="Asset Allocation" description="By asset class">
          <AllocationPanel allocation={d.allocation} />
        </Card>
      </div>

      {/* Tier 2 — primary financial KPIs */}
      <section>
        <SectionHeading
          title="Financial Position"
          description="Consolidated across all members, entities and connected accounts."
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          <MetricCard
            emphasis
            href="/broker-hub"
            label="Total Listed Equity"
            value={formatCompactINR(m.totalListedEquity)}
            sublabel={`${d.brokerAccounts.length} broker accounts`}
            icon={<Icon name="broker" size={18} />}
          />
          <MetricCard
            emphasis
            tone="positive"
            href={ROUTES.brokerHub}
            label="Broker Cash"
            value={formatCompactINR(m.brokerCash)}
            sublabel="Angel funds / RMS"
            icon={<Icon name="cash" size={18} />}
          />
          <MetricCard
            emphasis
            href={ROUTES.reconciliation}
            label="Open Exceptions"
            value={String(openReconExceptions)}
            tone={openReconExceptions > 0 ? "warning" : "default"}
            sublabel="Investment reconciliation"
            icon={<Icon name="alert" size={18} />}
          />
          <MetricCard
            emphasis
            href="/insurance-vault"
            label="Insurance Cover"
            value={formatCompactINR(m.insuranceCover)}
            sublabel={`${m.activePolicyCount} active policies`}
            icon={<Icon name="insurance" size={18} />}
          />
        </div>
      </section>

      {/* Investment ledger — internal FIFO engine */}
      <section>
        <SectionHeading
          title="Investment Ledger"
          description="Computed live from the internal FIFO engine over stored trades."
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
          <MetricCard
            href={ROUTES.taxCentre}
            label="Listed Equity (Ledger)"
            value={formatCompactINR(ledgerEquity)}
            sublabel="Internal holdings"
            icon={<Icon name="broker" size={18} />}
          />
          <MetricCard
            href={ROUTES.taxCentre}
            label="Realised Gain"
            value={formatCompactINR(realisedGain)}
            tone={realisedGain >= 0 ? "positive" : "negative"}
            sublabel="FIFO closed lots"
            icon={<Icon name="funds" size={18} />}
          />
          <MetricCard
            href={ROUTES.taxCentre}
            label="Unrealised Gain"
            value={formatCompactINR(unrealisedGain)}
            tone={unrealisedGain >= 0 ? "positive" : "negative"}
            sublabel={`${ledger.unrealisedGain.pricedCount} priced · ${ledger.unrealisedGain.pendingCount} pending`}
            icon={<Icon name="sparkle" size={18} />}
          />
          <MetricCard
            href={ROUTES.reconciliation}
            label="Open Recon Exceptions"
            value={String(openReconExceptions)}
            tone={openReconExceptions > 0 ? "warning" : "default"}
            sublabel="Investment reconciliation"
            icon={<Icon name="alert" size={18} />}
          />
          <MetricCard
            href={ROUTES.taxImports}
            label="Last Trade Import"
            value={lastImport ? importStatusLabel[lastImport.status] ?? lastImport.status : "None yet"}
            sublabel={lastImport ? formatDate(lastImport.uploadedAt) : "Angel report import"}
            icon={<Icon name="download" size={18} />}
          />
          <MetricCard
            href={ROUTES.reconciliation}
            label="Last Reconciliation"
            value={recon.lastRunAt ? formatDate(recon.lastRunAt) : "Not run"}
            sublabel="Investment recon run"
            icon={<Icon name="sync" size={18} />}
          />
        </div>
      </section>

      {/* Tier 3 — operations & alerts */}
      <section>
        <SectionHeading
          title="Operations & Alerts"
          description="Items awaiting review or action across the platform."
        />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <MetricCard
            label="Operational Exceptions"
            value={String(m.openExceptions)}
            tone={m.openExceptions > 0 ? "warning" : "default"}
            sublabel={`${m.highSeverityExceptions} high severity`}
            icon={<Icon name="alert" size={18} />}
          />
          <MetricCard
            label="Pending Authentications"
            value={String(m.pendingAuthentications)}
            tone="negative"
            sublabel="Re-auth required to sync"
            icon={<Icon name="shield" size={18} />}
          />
          <MetricCard
            label="Premiums Due"
            value={`${m.premiumsDue.count} · ${formatCompactINR(m.premiumsDue.amount)}`}
            tone="warning"
            sublabel="Next 45 days"
            icon={<Icon name="insurance" size={18} />}
          />
          <MetricCard
            label="Documents"
            value={String(d.documentCount)}
            sublabel="In the Document Vault"
            icon={<Icon name="documents" size={18} />}
          />
        </div>
      </section>

      {/* Operational previews */}
      <section>
        <SectionHeading
          title="Operational Previews"
          description="Live snapshots that link through to each operating module."
        />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card
            title="Broker Account Overview"
            description={`Equity value and connection health · Last synced ${d.lastSyncedAt ? formatDateTime(d.lastSyncedAt) : "never"}`}
            action={
              <Button variant="ghost" size="sm" href="/broker-hub">
                Open Broker Hub
              </Button>
            }
            padded={false}
          >
            <BrokerOverview brokerAccounts={d.brokerAccounts} />
          </Card>

          <Card
            title="Operational Exceptions"
            description="Highest-priority open items flagged for review."
            action={
              <Button variant="ghost" size="sm" href={ROUTES.reconciliation}>
                Open Reconciliation Centre
              </Button>
            }
            padded={false}
          >
            <ExceptionsPreview exceptions={d.exceptions} />
          </Card>

          <Card
            title="Tally Sync Status"
            description="Books of account reconciliation by entity."
            action={
              <Button variant="ghost" size="sm" href="/tally-sync">
                Open Tally Sync
              </Button>
            }
            padded={false}
          >
            <TallyStatus tallyCompanies={d.tallyCompanies} />
          </Card>

          <Card
            title="Insurance Premiums Due"
            description="Premiums falling due within the next 45 days."
            action={
              <Button variant="ghost" size="sm" href="/insurance-vault">
                Open Insurance Vault
              </Button>
            }
            padded={false}
          >
            <PremiumsDue premiumsDueSoon={d.premiumsDueSoon} />
          </Card>

          <Card
            title="Document Vault"
            description="Most recently added statements, notes and legal documents."
            action={
              <Button variant="ghost" size="sm" href="/document-vault">
                Open Document Vault
              </Button>
            }
            padded={false}
            className="lg:col-span-2"
          >
            <DocumentsPreview vaultDocuments={d.documents} />
          </Card>
        </div>
      </section>
    </div>
  );
}
