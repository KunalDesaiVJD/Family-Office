import type { Metadata } from "next";

import { PageHeader } from "@/components/ui";
import { MoversClient } from "@/components/tools/MoversClient";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "F&O Movers" };

export default async function MoversPage() {
  await requireSession();
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title="F&O Movers"
        description="Today's biggest moves in futures prices and open interest, open-interest build-up and put-call ratios, from Angel's market data."
      />
      <TradingToolsNav active={ROUTES.marketMovers} />
      <MoversClient />
    </div>
  );
}
