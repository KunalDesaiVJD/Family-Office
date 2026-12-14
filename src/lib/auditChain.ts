import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export interface AuditInput {
  tenantId: string;
  actor: string;
  action: string;
  entity: string;
  detail?: string;
  ipAddress?: string;
}

/**
 * Appends a hash-chained audit entry: each row's hash covers its own fields
 * and the previous row's hash for the tenant, so any edit or deletion breaks
 * the chain. Plain module (no "server-only") so command-line scripts can use it.
 */
export async function appendAudit(db: PrismaClient, input: AuditInput): Promise<void> {
  await db.$transaction(async (tx) => {
    // Serialise writers per tenant so two entries never share a prevHash.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.tenantId}))`;
    const prev = await tx.auditLog.findFirst({
      where: { tenantId: input.tenantId },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      select: { hash: true },
    });
    const timestamp = new Date();
    const prevHash = prev?.hash ?? null;
    const hash = createHash("sha256")
      .update(
        JSON.stringify([prevHash, input.tenantId, input.actor, input.action, input.entity, input.detail ?? "", input.ipAddress ?? "", timestamp.toISOString()]),
      )
      .digest("hex");
    await tx.auditLog.create({ data: { ...input, timestamp, prevHash, hash } });
  });
}
