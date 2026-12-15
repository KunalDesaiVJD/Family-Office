import "server-only";

import { DOCUMENT_CATEGORIES } from "@/config/documentCategories";
import { getDb } from "../db";
import { getCurrentTenantId, withTenant } from "../tenant";
import { day, lower } from "./mappers";
import type { DocumentCategory, DocumentStatus, VaultDocument } from "@/types/document";
import type { DocumentCategoryRecord } from "@/types/master";

/** Documents in the vault (archived ones are hidden), newest first. */
export function listVaultDocuments(limit?: number): Promise<VaultDocument[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().document.findMany({
      where: { tenantId, status: { not: "ARCHIVED" } },
      orderBy: [{ uploadedAt: "desc" }, { createdAt: "desc" }],
      take: limit,
    });
    return rows.map((d) => ({
      id: d.id,
      tenantId: d.tenantId,
      name: d.name,
      category: lower<DocumentCategory>(d.category),
      owner: d.ownerName ?? "",
      sizeKb: d.sizeKb,
      uploadedAt: day(d.uploadedAt ?? d.createdAt),
      status: lower<DocumentStatus>(d.status),
      hasFile: Boolean(d.storageRef),
    }));
  });
}

export function countVaultDocuments(): Promise<number> {
  return withTenant(0, (tenantId) =>
    getDb().document.count({ where: { tenantId, status: { not: "ARCHIVED" } } }),
  );
}

export async function listDocumentCategories(): Promise<DocumentCategoryRecord[]> {
  const tenantId = await getCurrentTenantId();
  const counts = new Map<string, number>();
  if (tenantId) {
    const groups = await getDb().document.groupBy({
      by: ["category"],
      where: { tenantId, status: { not: "ARCHIVED" } },
      _count: { _all: true },
    });
    for (const g of groups) counts.set(g.category.toLowerCase(), g._count._all);
  }
  return DOCUMENT_CATEGORIES.map((c) => ({
    id: `cat_${c.code}`,
    tenantId: tenantId ?? "",
    code: c.code,
    label: c.label,
    description: c.description,
    retentionMonths: c.retentionMonths,
    documentCount: counts.get(c.code) ?? 0,
    status: "active" as const,
  }));
}
