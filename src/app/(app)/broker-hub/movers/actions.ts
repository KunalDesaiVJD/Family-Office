"use server";

import type { ExpiryBucket, MoversResult } from "@/lib/trading/engineRequests";
import { requireSession } from "@/server/auth/session";
import { askEngine, type EngineAnswer } from "@/server/trading/askEngine";

export async function fetchMovers(expiry: ExpiryBucket): Promise<EngineAnswer<MoversResult>> {
  const { user, tenant } = await requireSession();
  return askEngine<MoversResult>({ tenantId: tenant.id, userId: user.id, kind: "MOVERS", params: { expiry } });
}
