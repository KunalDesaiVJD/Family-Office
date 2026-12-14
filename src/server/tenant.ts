import "server-only";

import { cache } from "react";

import { getDb, isDatabaseConfigured } from "./db";

/**
 * Resolves the tenant for the current request. Until portal sign-in is wired
 * to the database, the tenant comes from FWOS_TENANT_SLUG (server-only) or
 * NEXT_PUBLIC_DEFAULT_TENANT. Returns null when no database is connected or
 * the tenant row does not exist yet, so screens render their empty states.
 */
export const getCurrentTenantId = cache(async (): Promise<string | null> => {
  if (!isDatabaseConfigured()) return null;
  const slug = process.env.FWOS_TENANT_SLUG ?? process.env.NEXT_PUBLIC_DEFAULT_TENANT;
  if (!slug) return null;
  const tenant = await getDb().tenant.findUnique({ where: { slug }, select: { id: true } });
  return tenant?.id ?? null;
});

/** Runs a tenant-scoped query, or returns the fallback when there is no tenant. */
export async function withTenant<T>(
  fallback: T,
  query: (tenantId: string) => Promise<T>,
): Promise<T> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return fallback;
  return query(tenantId);
}
