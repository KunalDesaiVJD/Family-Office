import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";

export type ServiceComponent = "PORTAL" | "DATABASE" | "ENGINE" | "PUBLIC_LINK" | "UPDATE" | "WATCHDOG";

export interface ServiceHealthRow {
  component: string;
  status: string;
  detail: string | null;
  checkedAt: string;
  changedAt: string;
}

export interface ServiceHealthEventRow {
  id: string;
  component: string;
  action: string;
  detail: string | null;
  commit: string | null;
  createdAt: string;
}

/** Latest status per component and the most recent watchdog / updater actions. */
export function getServiceHealth(
  eventLimit = 12,
): Promise<{ components: ServiceHealthRow[]; events: ServiceHealthEventRow[] }> {
  return withTenant({ components: [], events: [] }, async (tenantId) => {
    const db = getDb();
    const [components, events] = await Promise.all([
      db.serviceHealth.findMany({ where: { tenantId } }),
      db.serviceHealthEvent.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        take: eventLimit,
      }),
    ]);
    return {
      components: components.map((c) => ({
        component: c.component,
        status: c.status,
        detail: c.detail,
        checkedAt: c.checkedAt.toISOString(),
        changedAt: c.changedAt.toISOString(),
      })),
      events: events.map((e) => ({
        id: e.id,
        component: e.component,
        action: e.action,
        detail: e.detail,
        commit: e.commit,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  });
}
