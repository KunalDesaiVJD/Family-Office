// Price alerts on the office PC. Every second: read the active alerts, compare
// them with the live prices this engine already saves (LiveQuote), and mark
// each alert whose level was reached as TRIGGERED, with an audit entry and a
// live signal so open portals show it at once. Alerts never place orders.
import { Prisma, type PrismaClient } from "@prisma/client";
import { appendAudit } from "../../../../src/lib/auditChain";
import { quoteKey } from "../../../../src/lib/market/marketData";
import { ALERT_QUOTE_MAX_AGE_MS, alertReached, describeAlert } from "../../../../src/lib/market/priceAlerts";
import { notifyLive } from "../live/notify";
import { log } from "./config";

export class AlertWorker {
  constructor(private readonly db: PrismaClient) {}

  async check(): Promise<void> {
    const alerts = await this.db.priceAlert.findMany({ where: { status: "ACTIVE" }, take: 1000 });
    if (alerts.length === 0) return;
    const keys = new Map(alerts.map((a) => [quoteKey(a.exchange, a.token), { exchange: a.exchange, token: a.token }]));
    const quotes = await this.db.liveQuote.findMany({
      where: { OR: [...keys.values()], updatedAt: { gte: new Date(Date.now() - ALERT_QUOTE_MAX_AGE_MS) } },
      select: { exchange: true, token: true, ltp: true },
    });
    const ltpBy = new Map(quotes.map((q) => [quoteKey(q.exchange, q.token), Number(q.ltp)]));

    for (const alert of alerts) {
      const ltp = ltpBy.get(quoteKey(alert.exchange, alert.token));
      if (ltp === undefined || !alertReached(alert.condition, Number(alert.price), ltp)) continue;
      const moved = await this.db.priceAlert.updateMany({
        where: { id: alert.id, status: "ACTIVE" },
        data: { status: "TRIGGERED", triggeredAt: new Date(), triggeredPrice: new Prisma.Decimal(ltp) },
      });
      if (moved.count === 0) continue;
      const text = describeAlert(alert.symbol.replace(/-(EQ|BE|BZ|SM|ST)$/, ""), alert.condition, Number(alert.price));
      await appendAudit(this.db, {
        tenantId: alert.tenantId,
        actor: "office-pc",
        action: "PRICE_ALERT_TRIGGERED",
        entity: `Alert · ${alert.symbol} · ${alert.id}`,
        detail: `${text}; last price ${ltp}`,
      });
      await notifyLive(this.db, alert.tenantId, "alerts", [alert.id]);
      log(`Price alert ${alert.id}: ${text} (last ${ltp})`);
    }
  }
}
