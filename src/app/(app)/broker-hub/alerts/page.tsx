import type { Metadata } from "next";

import { AlertForm, type AlertPreset } from "@/components/alerts/AlertForm";
import { AlertList } from "@/components/alerts/AlertList";
import { NotifyToggle } from "@/components/alerts/NotifyToggle";
import { TradingToolsNav } from "@/components/tools/TradingToolsNav";
import { PageHeader } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import { requireSession } from "@/server/auth/session";
import { listAlerts } from "@/server/data/priceAlerts";
import { findInstrument } from "@/server/data/trading";
import { getDb } from "@/server/db";

export const metadata: Metadata = { title: "Price Alerts" };

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ x?: string; t?: string }> }) {
  const { user, tenant } = await requireSession();
  const { x, t } = await searchParams;
  const [alerts, instrument] = await Promise.all([listAlerts(tenant.id, user.id), x && t ? findInstrument(x, t) : Promise.resolve(null)]);
  let preset: AlertPreset | null = null;
  if (instrument) {
    const q = await getDb().liveQuote.findFirst({ where: { exchange: instrument.exchange, token: instrument.token }, select: { ltp: true } });
    preset = { instrument, ltp: q && Number(q.ltp) > 0 ? Number(q.ltp) : null };
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Price Alerts"
        description="Get told when a share or contract reaches your price. The office PC checks live Angel prices every second; alerts only notify, they never trade."
        actions={<NotifyToggle />}
      />
      <TradingToolsNav active={ROUTES.alerts} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <section className="h-fit rounded-xl3 bg-card p-5 shadow-card">
          <h2 className="mb-4 text-[15px] font-semibold text-ink">New alert</h2>
          <AlertForm key={instrument ? `${instrument.exchange}:${instrument.token}` : "blank"} preset={preset} />
        </section>
        <AlertList alerts={alerts} />
      </div>
    </div>
  );
}
