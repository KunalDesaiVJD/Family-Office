import "server-only";

import { getDb } from "../db";
import { getCurrentTenantId, withTenant } from "../tenant";
import { day, iso, lower } from "./mappers";
import type { FeatureFlagKey, Tenant, TenantUser } from "@/types/tenant";

export async function getTenantProfile(): Promise<Tenant | null> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return null;
  const t = await getDb().tenant.findUnique({ where: { id: tenantId }, include: { featureFlags: true } });
  if (!t) return null;
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    plan: lower(t.plan),
    planId: t.planId,
    baseCurrency: t.baseCurrency,
    timeZone: t.timeZone,
    primaryContact: t.primaryContact,
    onboardedAt: day(t.onboardedAt),
    featureFlags: Object.fromEntries(t.featureFlags.map((f) => [f.key as FeatureFlagKey, f.enabled])),
  };
}

/** Portal users. The role shown is the role's display name. */
export function listPortalUsers(): Promise<(Omit<TenantUser, "role"> & { role: string })[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().user.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
      include: { role: { select: { name: true } } },
    });
    return rows.map((u) => ({
      id: u.id,
      tenantId: u.tenantId,
      name: u.name,
      email: u.email,
      role: u.role.name,
      status: lower(u.status),
      lastActiveAt: iso(u.lastActiveAt),
    }));
  });
}
