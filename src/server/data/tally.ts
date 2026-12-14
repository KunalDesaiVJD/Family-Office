import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, lower, num } from "./mappers";
import type { ReconciliationException, TallyCompany } from "@/types";

export function listTallyCompanies(): Promise<TallyCompany[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().tallyCompany.findMany({
      where: { tenantId },
      orderBy: { companyName: "asc" },
    });
    return rows.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      entityId: c.entityId ?? "",
      companyName: c.companyName,
      gstin: c.gstin ?? "",
      financialYear: c.financialYear,
      lastSyncedAt: iso(c.lastSyncedAt),
      syncState: lower(c.syncState),
      ledgerCount: c.ledgerCount,
      closingBalance: num(c.closingBalance),
    }));
  });
}

/** Open and in-review exceptions, optionally limited to one source. */
export function listOpenExceptions(source?: string): Promise<ReconciliationException[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().reconciliationException.findMany({
      where: { tenantId, status: { not: "RESOLVED" }, ...(source ? { source } : {}) },
      orderBy: { raisedAt: "desc" },
    });
    return rows.map((e) => ({
      id: e.id,
      tenantId: e.tenantId,
      source: e.source,
      description: e.description,
      severity: lower(e.severity),
      amount: num(e.amount),
      status: lower(e.status),
      raisedAt: iso(e.raisedAt),
    }));
  });
}
