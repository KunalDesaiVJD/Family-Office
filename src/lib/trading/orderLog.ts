import type { OrderEventSource, OrderStatus, Prisma, PrismaClient } from "@prisma/client";
import { appendAudit } from "../auditChain";
import { notifyLive } from "../../../apps/api/src/live/notify";

/**
 * Change an order's status and write the append-only order event and the
 * audit entry. The update only applies if the order is still in the status
 * we read, so two writers can never both move the same order. Plain module
 * (no "server-only") so the office PC's order worker uses the same code.
 */
export async function recordStatusChange(
  db: PrismaClient,
  order: { id: string; tenantId: string; status: OrderStatus; symbol: string },
  toStatus: OrderStatus,
  source: OrderEventSource,
  data: Prisma.OrderUpdateManyMutationInput = {},
  actor: { id?: string; label?: string } = {},
): Promise<boolean> {
  const moved = await db.$transaction(async (tx) => {
    const res = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { ...data, status: toStatus },
    });
    if (res.count === 0) return false;
    await tx.orderEvent.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        fromStatus: order.status,
        toStatus,
        source,
        actorId: actor.id ?? null,
        detail: data.statusReason || data.brokerStatusText
          ? { reason: String(data.statusReason ?? data.brokerStatusText ?? "") }
          : undefined,
      },
    });
    return true;
  });
  if (moved) {
    await appendAudit(db, {
      tenantId: order.tenantId,
      actor: actor.label ?? (source === "PORTAL" ? "portal" : source === "BROKER" ? "angel" : "office-pc"),
      action: `ORDER_${toStatus}`,
      entity: `Order · ${order.symbol} · ${order.id}`,
      detail: typeof data.statusReason === "string" ? data.statusReason : undefined,
    });
    await notifyLive(db, order.tenantId, "orders", [order.id]);
  }
  return moved;
}
