import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, iso, lower, num } from "./mappers";
import type { AuditLogEntry } from "@/types/tenant";

export interface ApprovalRequest {
  id: string;
  tenantId: string;
  request: string;
  entity: string;
  requestedBy: string;
  amount: number;
  stage: "pending" | "awaiting_checker" | "approved" | "rejected";
  raisedAt: string;
}

export function listApprovalRequests(): Promise<ApprovalRequest[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().approval.findMany({
      where: { tenantId },
      orderBy: { raisedAt: "desc" },
      take: 200,
    });
    return rows.map((a) => ({
      id: a.id,
      tenantId: a.tenantId,
      request: a.request,
      entity: a.entity ?? "",
      requestedBy: a.requestedBy ?? "",
      amount: num(a.amount),
      stage: lower<ApprovalRequest["stage"]>(a.stage),
      raisedAt: day(a.raisedAt),
    }));
  });
}

export function listAuditLog(limit = 100): Promise<AuditLogEntry[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().auditLog.findMany({
      where: { tenantId },
      orderBy: { timestamp: "desc" },
      take: limit,
    });
    return rows.map((e) => ({
      id: e.id,
      tenantId: e.tenantId,
      actor: e.actor,
      action: e.action,
      entity: e.entity,
      detail: e.detail ?? "",
      timestamp: iso(e.timestamp),
      ipAddress: e.ipAddress ?? undefined,
    }));
  });
}
