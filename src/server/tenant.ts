import "server-only";

import { cache } from "react";

import { getSession } from "./auth/session";
import { isDatabaseConfigured } from "./db";

/**
 * The tenant of the signed-in user. Every query is scoped by it, so one
 * tenant can never read another's rows. Returns null when nobody is signed in
 * or no database is connected, and screens then render their empty states.
 */
export const getCurrentTenantId = cache(async (): Promise<string | null> => {
  if (!isDatabaseConfigured()) return null;
  const session = await getSession();
  return session?.tenant.id ?? null;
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

/** Tenant that the sign-in form logs into (this deployment serves one tenant). */
export function loginTenantSlug(): string | undefined {
  return process.env.FWOS_TENANT_SLUG ?? process.env.NEXT_PUBLIC_DEFAULT_TENANT;
}
