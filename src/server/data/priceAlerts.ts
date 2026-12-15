import "server-only";

import { getDb } from "@/server/db";
import type { AlertCondition } from "@/lib/market/priceAlerts";

export interface AlertRow {
  id: string;
  exchange: string;
  token: string;
  symbol: string;
  name: string;
  condition: AlertCondition;
  price: number;
  note: string;
  status: "ACTIVE" | "TRIGGERED" | "CANCELLED";
  createdAt: string;
  triggeredAt: string | null;
  triggeredPrice: number | null;
  seen: boolean;
  /** Last price the office PC saved, for distance-to-level. */
  ltp: number | null;
}

const display = (symbol: string) => symbol.replace(/-(EQ|BE|BZ|SM|ST)$/, "");

/** One user's alerts: active first, then the last 50 triggered or cancelled. */
export async function listAlerts(tenantId: string, userId: string): Promise<AlertRow[]> {
  const db = getDb();
  const [active, done] = await Promise.all([
    db.priceAlert.findMany({ where: { tenantId, userId, status: "ACTIVE" }, orderBy: { createdAt: "desc" } }),
    db.priceAlert.findMany({ where: { tenantId, userId, status: { not: "ACTIVE" } }, orderBy: { updatedAt: "desc" }, take: 50 }),
  ]);
  const rows = [...active, ...done];
  const quotes = rows.length
    ? await db.liveQuote.findMany({ where: { OR: rows.map((r) => ({ exchange: r.exchange, token: r.token })) }, select: { exchange: true, token: true, ltp: true } })
    : [];
  const ltp = new Map(quotes.map((q) => [`${q.exchange}:${q.token}`, Number(q.ltp)]));
  return rows.map((a) => ({
    id: a.id,
    exchange: a.exchange,
    token: a.token,
    symbol: display(a.symbol),
    name: a.name,
    condition: a.condition,
    price: Number(a.price),
    note: a.note,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
    triggeredAt: a.triggeredAt?.toISOString() ?? null,
    triggeredPrice: a.triggeredPrice === null ? null : Number(a.triggeredPrice),
    seen: Boolean(a.seenAt),
    ltp: ltp.get(`${a.exchange}:${a.token}`) || null,
  }));
}
