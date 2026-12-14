import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { lower, numOrNull } from "./mappers";
import type { ApprovalPolicy, PermissionGrant, TradingSegment } from "@/types/controlPanel";

export function listPermissionGrants(): Promise<PermissionGrant[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().permissionGrant.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((g) => ({
      id: g.id,
      tenantId: g.tenantId,
      userId: g.userId,
      brokerAccountId: g.brokerAccountId,
      segment: g.segment ? lower<TradingSegment>(g.segment) : null,
      canCreate: g.canCreate,
      canApprove: g.canApprove,
      canModify: g.canModify,
      canCancel: g.canCancel,
      maxOrderValue: numOrNull(g.maxOrderValue),
      maxDailyTurnover: numOrNull(g.maxDailyTurnover),
      windowStart: g.windowStart,
      windowEnd: g.windowEnd,
      active: g.active,
    }));
  });
}

export function listApprovalPolicies(): Promise<ApprovalPolicy[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().approvalPolicy.findMany({
      where: { tenantId },
      orderBy: { priority: "asc" },
    });
    return rows.map((p) => ({
      id: p.id,
      tenantId: p.tenantId,
      name: p.name,
      priority: p.priority,
      brokerAccountId: p.brokerAccountId,
      segment: p.segment ? lower<TradingSegment>(p.segment) : null,
      minOrderValue: numOrNull(p.minOrderValue),
      requirement: lower(p.requirement),
      active: p.active,
    }));
  });
}

/** Portal users of the tenant, for labelling grants. */
export function listTenantUsers(): Promise<{ id: string; name: string; email: string }[]> {
  return withTenant([], (tenantId) =>
    getDb().user.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, email: true },
    }),
  );
}
