import type { Metadata } from "next";

import { Button, EmptyState, PageHeader } from "@/components/ui";
import { TradeTerminal } from "@/components/trading/terminal/TradeTerminal";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";
import { getMarketData } from "@/server/data/market";
import { getTradingData } from "@/server/data/trading";

export const metadata: Metadata = { title: "Trade" };

export default async function TradePage() {
  const { user, tenant } = await requireSession();
  const [market, trading] = await Promise.all([getMarketData(tenant.id, user.id), getTradingData()]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Trade"
        description="Live prices, charts and market depth from Angel, refreshed every second by the office PC. Limit orders only; every order passes the Control Panel rules and leaves from the office's static IP."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" href={ROUTES.angelApi}>Angel API details</Button>
            <Button variant="outline" href={ROUTES.brokerHub}>Back to Broker Hub</Button>
          </div>
        }
      />
      {!trading.instrumentsLoaded ? (
        <EmptyState
          title="Instrument list not loaded yet"
          description="The office PC downloads Angel's symbol list when its Angel engine starts. Check back in a few minutes."
        />
      ) : (
        <TradeTerminal
          initial={{ ...market, trading, at: new Date().toISOString() }}
          userId={user.id}
          isAdmin={user.role === "family_admin"}
        />
      )}
    </div>
  );
}
