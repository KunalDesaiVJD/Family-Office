import type { Metadata } from "next";

import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { WatchlistBoard } from "@/components/trading/watchlist/WatchlistRail";
import { PageHeader } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Watchlist" };

export default async function WatchlistPage() {
  await requireSession();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Watchlist"
        description="Your named lists with live Angel prices, day range, volume and 52-week band. Click a symbol to open its chart, or use B / S to trade."
      />
      <TradingToolsNav active={ROUTES.watchlist} />
      <WatchlistBoard />
    </div>
  );
}
