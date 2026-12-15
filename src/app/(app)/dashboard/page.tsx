import type { Metadata } from "next";
import { MetricCard } from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatCompactINR, formatDateTime } from "@/lib/format";
import { getConnectorHealth } from "@/lib/brokerStatus";
import { ConnectorStatusBanner } from "@/components/broker/ConnectorStatusBanner";
import { ROUTES } from "@/config/routes";
import { isDatabaseConfigured } from "@/server/db";
import { getDashboardData } from "@/server/data/dashboard";
import { getAttentionItems } from "@/server/data/attention";
import { getPortfolioData } from "@/server/data/portfolio";
import { HomeLive } from "@/components/dashboard/HomeLive";
import { NeedsAttention } from "@/components/dashboard/NeedsAttention";
import { HomeFunds } from "@/components/dashboard/HomeFunds";
import { getFundsOverview } from "@/server/data/fundsBoard";
import { requireSession } from "@/server/auth/session";
import { getMarketData, type MarketData } from "@/server/data/market";

export const metadata: Metadata = { title: "Home" };

/**
 * Home is one screen: live family value and members, markets, movers and top
 * holdings, then a single "Needs your attention" list and four links into the
 * books. Every value comes from live holdings x last price plus Angel cash.
 */
export default async function DashboardPage() {
  const { user, tenant } = await requireSession();
  const emptyMarket: MarketData = { indices: [], watchlists: [], activeWatchlistId: null, watchlist: [], holdings: [], positions: [], quotesUpdatedAt: null };
  const [d, { ledger }, attention, market, funds] = await Promise.all([
    getDashboardData(),
    getPortfolioData(),
    getAttentionItems().catch(() => []),
    // Live prices need the database; the page still renders without them.
    isDatabaseConfigured() ? getMarketData(tenant.id, user.id).catch(() => emptyMarket) : emptyMarket,
    getFundsOverview(),
  ]);
  const m = d.metrics;
  const health = getConnectorHealth({
    databaseConnected: isDatabaseConfigured(),
    accountCount: d.brokerAccounts.length,
    lastSyncedAt: d.lastSyncedAt,
  });
  const realisedGain = ledger.realisedGain.realisedGain;
  const angelCash = d.brokerAccounts.reduce((s, a) => s + a.cashBalance, 0);
  const tallyBehind = d.tallyCompanies.filter((c) => c.syncState !== "synced").length;

  return (
    <div className="space-y-6">
      <HomeLive
        attention={<NeedsAttention items={attention} />}
        firstName={user.name.split(/\s+/)[0] ?? ""}
        holdings={market.holdings}
        watchlist={market.watchlist}
        indices={market.indices}
        accounts={d.brokerAccounts.map((a) => ({ id: a.id, memberId: a.memberId, owner: a.ownerName, clientCode: a.clientCode, equity: a.equityValue, cash: a.cashBalance, source: a.valuationSource, asOf: a.valuationAsOf }))}
        syncedValue={m.consolidatedNetWorth}
      />

      <HomeFunds funds={funds} />

      <ConnectorStatusBanner health={health} />

      <section aria-label="Books and records" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <MetricCard
          href={ROUTES.taxCentre}
          label="Realised gain (books)"
          value={formatCompactINR(realisedGain)}
          tone={realisedGain >= 0 ? "positive" : "negative"}
          sublabel="FIFO, all closed lots"
          icon={<Icon name="funds" size={18} />}
        />
        <MetricCard
          href={ROUTES.fundsRegister}
          label="Angel cash"
          value={formatCompactINR(angelCash)}
          sublabel={`${d.brokerAccounts.length} Angel accounts`}
          icon={<Icon name="cash" size={18} />}
        />
        <MetricCard
          href={ROUTES.tallySync}
          label="Tally"
          value={d.tallyCompanies.length ? (tallyBehind ? `${tallyBehind} behind` : "In sync") : "Not linked"}
          tone={tallyBehind ? "warning" : "default"}
          sublabel={`${d.tallyCompanies.length} companies${d.lastSyncedAt ? ` · Angel synced ${formatDateTime(d.lastSyncedAt)}` : ""}`}
          icon={<Icon name="sync" size={18} />}
        />
        <MetricCard
          href={ROUTES.documentVault}
          label="Documents"
          value={String(d.documentCount)}
          sublabel="In the Document Vault"
          icon={<Icon name="documents" size={18} />}
        />
      </section>
    </div>
  );
}
