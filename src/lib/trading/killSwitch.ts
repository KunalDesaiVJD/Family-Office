// Kill switch: while a halt is open, no new order or GTT is accepted or sent
// for that account (or for every account, when the halt has no account).
// Plain module so the portal and the office PC's order worker share it.
import type { PrismaClient } from "@prisma/client";

export interface HaltLike {
  brokerAccountId: string | null;
  liftedAt: Date | null;
  reason: string;
}

/** Whether a halt blocks trading on this account. */
export function haltCovers(halt: HaltLike, brokerAccountId: string): boolean {
  return halt.liftedAt === null && (halt.brokerAccountId === null || halt.brokerAccountId === brokerAccountId);
}

export function haltMessage(halt: HaltLike): string {
  const scope = halt.brokerAccountId ? "this account" : "every family account";
  return `The kill switch is on for ${scope} (${halt.reason}). Nothing was sent to Angel.`;
}

/** The open halt that blocks this account, if any. */
export async function findActiveHalt(
  db: Pick<PrismaClient, "tradingHalt">,
  tenantId: string,
  brokerAccountId: string,
): Promise<HaltLike | null> {
  return db.tradingHalt.findFirst({
    where: { tenantId, liftedAt: null, OR: [{ brokerAccountId: null }, { brokerAccountId }] },
    orderBy: { createdAt: "desc" },
    select: { brokerAccountId: true, liftedAt: true, reason: true },
  });
}
