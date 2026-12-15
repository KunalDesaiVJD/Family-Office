import type { Metadata } from "next";

import { Button, EmptyState } from "@/components/ui";
import { TradeTerminal } from "@/components/trading/terminal/TradeTerminal";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";
import { getMarketData } from "@/server/data/market";
import { findInstrument, getTradingData } from "@/server/data/trading";

export const metadata: Metadata = { title: "Trade" };

export default async function TradePage({ searchParams }: { searchParams: Promise<{ x?: string; t?: string }> }) {
  const { user, tenant } = await requireSession();
  const { x, t } = await searchParams;
  const [market, trading, focus] = await Promise.all([
    getMarketData(tenant.id, user.id),
    getTradingData(),
    x && t ? findInstrument(x, t) : Promise.resolve(null),
  ]);

  return (
    <div className="space-y-5">
      {/* Compact header: the terminal itself is the page. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium text-brand-blue">Broker Hub</p>
          <h1 className="text-display-sm font-semibold text-ink">Trade</h1>
          <p className="mt-1 hidden text-[13px] text-muted sm:block">Live Angel prices streamed by the office PC. Limit orders only, checked against the Control Panel rules.</p>
        </div>
        <div className="hidden gap-2 sm:flex">
          <Button variant="outline" size="sm" href={ROUTES.angelApi}>Angel API details</Button>
          <Button variant="outline" size="sm" href={ROUTES.brokerHub}>Broker Hub</Button>
        </div>
      </div>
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
          focus={focus}
          key={focus ? `${focus.exchange}:${focus.token}` : "watchlist"}
        />
      )}
    </div>
  );
}
