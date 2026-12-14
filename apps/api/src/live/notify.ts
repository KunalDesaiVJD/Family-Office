import type { PrismaClient } from "@prisma/client";

/**
 * One real-time channel from the office server to every open portal.
 *
 * Writers (the Angel engine, server actions) call notifyLive after a change
 * is committed. Postgres delivers it to the portal's single listener
 * (src/server/live/bus.ts), which streams it to signed-in browsers of the same
 * tenant over /api/live. Messages are small signals ("orders changed"), not
 * the data itself: screens reload what they show, so nothing secret or large
 * travels through the channel.
 */
export const LIVE_CHANNEL = "fwos_live";

export const LIVE_TOPICS = ["resync", "quotes", "orders", "trades", "holdings", "positions", "funds"] as const;
export type LiveTopic = (typeof LIVE_TOPICS)[number];

export interface LiveMessage {
  tenantId: string;
  topic: LiveTopic;
  /** Optional ids the change touched (e.g. broker account ids); kept short. */
  ids?: string[];
  at: number;
}

export function isLiveMessage(v: unknown): v is LiveMessage {
  if (!v || typeof v !== "object") return false;
  const m = v as Record<string, unknown>;
  return typeof m.tenantId === "string" && (LIVE_TOPICS as readonly string[]).includes(m.topic as string);
}

/** Signal a committed change. Never throws: a missed signal only delays a screen. */
export async function notifyLive(
  db: Pick<PrismaClient, "$executeRaw">,
  tenantId: string,
  topic: LiveTopic,
  ids?: string[],
): Promise<void> {
  const msg: LiveMessage = { tenantId, topic, at: Date.now(), ...(ids?.length ? { ids: ids.slice(0, 20) } : {}) };
  try {
    await db.$executeRaw`SELECT pg_notify(${LIVE_CHANNEL}, ${JSON.stringify(msg)})`;
  } catch {
    // ignore
  }
}
