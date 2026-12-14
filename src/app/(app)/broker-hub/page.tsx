import type { Metadata } from "next";
import { PageHeader, Button } from "@/components/ui";
import { Icon } from "@/components/icons";
import { ROUTES } from "@/config/routes";
import { BrokerHubTabs } from "@/components/broker/BrokerHubTabs";
import { ConnectorStatusBanner } from "@/components/broker/ConnectorStatusBanner";
import { getConnectorHealth } from "@/lib/brokerStatus";
import { isDatabaseConfigured } from "@/server/db";
import { getBrokerHubData } from "@/server/data/angel";

export const metadata: Metadata = { title: "Broker Hub" };

export default async function BrokerHubPage() {
  const data = await getBrokerHubData();
  const health = getConnectorHealth({
    databaseConnected: isDatabaseConfigured(),
    accountCount: data.accounts.length,
    lastSyncedAt: data.lastSyncedAt || null,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="V J Desai Family · Wealth"
        title="Broker Hub"
        description="Every family Angel One account: holdings, funds, orders, trades and positions, synced by the office PC. Place orders from Trade."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button href={ROUTES.brokerTrade} leftIcon={<Icon name="broker" size={16} />}>
              Trade
            </Button>
            <Button variant="outline" href={ROUTES.optionChain}>
              Trading tools
            </Button>
            <Button variant="outline" href={ROUTES.openingPositions}>
              Opening Positions
            </Button>
            <Button variant="outline" href={ROUTES.angelApi}>
              Angel API details
            </Button>
            <Button variant="outline" href={ROUTES.taxImports} leftIcon={<Icon name="download" size={16} />}>
              Trade Import
            </Button>
            <Button variant="outline" href={ROUTES.taxCentre} leftIcon={<Icon name="tax" size={16} />}>
              Tax Centre
            </Button>
            <Button variant="outline" href={ROUTES.reconciliation} leftIcon={<Icon name="sync" size={16} />}>
              Reconciliation
            </Button>
          </div>
        }
      />

      <ConnectorStatusBanner health={health} />

      <BrokerHubTabs
        health={health}
        accounts={data.accounts}
        holdings={data.holdings}
        orders={data.orders}
        trades={data.trades}
        positions={data.positions}
        ledger={data.ledger}
        syncRun={data.syncRun}
        accountSyncLogs={data.accountSyncLogs}
        funds={data.funds}
        lastSyncedAt={data.lastSyncedAt}
      />
    </div>
  );
}
