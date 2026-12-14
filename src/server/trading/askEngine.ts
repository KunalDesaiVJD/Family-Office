import "server-only";

import type { Prisma } from "@prisma/client";

import type { EngineRequestKind } from "@/lib/trading/engineRequests";
import { getDb } from "@/server/db";

export type EngineAnswer<T> = { ok: true; result: T } | { ok: false; error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask the office PC a question that needs Angel (the portal never calls Angel
 * itself) and wait for the answer. The engine polls for requests every half
 * second; most answers take one to four seconds.
 */
export async function askEngine<T>(
  input: { tenantId: string; userId: string; kind: EngineRequestKind; params: unknown; brokerAccountId?: string },
  timeoutMs = 15_000,
): Promise<EngineAnswer<T>> {
  const db = getDb();
  const req = await db.engineRequest.create({
    data: {
      tenantId: input.tenantId,
      requestedById: input.userId,
      kind: input.kind,
      brokerAccountId: input.brokerAccountId ?? null,
      params: input.params as Prisma.InputJsonValue,
    },
  });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(300);
    const row = await db.engineRequest.findUnique({ where: { id: req.id }, select: { status: true, result: true, error: true } });
    if (row?.status === "DONE") return { ok: true, result: row.result as T };
    if (row?.status === "FAILED") return { ok: false, error: row.error ?? "The office PC could not get this from Angel." };
  }
  await db.engineRequest.updateMany({
    where: { id: req.id, status: "PENDING" },
    data: { status: "FAILED", error: "Timed out waiting for the office PC.", completedAt: new Date() },
  });
  return {
    ok: false,
    error: "The office PC did not answer within 15 seconds. It may be switched off, or still logging in to Angel. Try again in a minute.",
  };
}
