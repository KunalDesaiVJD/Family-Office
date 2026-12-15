import type { Metadata } from "next";

import { EmptyState, PageHeader } from "@/components/ui";
import { OptionChainClient } from "@/components/tools/OptionChainClient";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";
import { listBaskets, listToolAccounts, listUnderlyings } from "@/server/data/tradingTools";

export const metadata: Metadata = { title: "Option Chain" };

export default async function OptionChainPage({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  await requireSession();
  const { u } = await searchParams;
  const [underlyings, accounts, baskets] = await Promise.all([listUnderlyings(), listToolAccounts(), listBaskets()]);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub · Trading tools"
        title="Option Chain"
        description="Live option prices, open interest, implied volatility and Greeks for any index or stock, fetched by the office PC from Angel."
      />
      <TradingToolsNav active={ROUTES.optionChain} />
      {underlyings.length === 0 ? (
        <EmptyState title="Instrument list not loaded yet" description="The office PC loads Angel's instrument list each morning. Once it has, every index and stock with options appears here." />
      ) : (
        <OptionChainClient
          key={u ?? "default"}
          initialName={u}
          underlyings={underlyings}
          accounts={accounts}
          baskets={baskets.filter((b) => b.status === "DRAFT").map((b) => ({ id: b.id, name: b.name }))}
        />
      )}
    </div>
  );
}
