import { notFound } from "next/navigation";

import { isFeatureEnabled } from "@/config/features";
import { getTenantProfile } from "@/server/data/admin";
import type { FeatureFlagKey } from "@/types/tenant";

/**
 * Server-side route guard for feature-flagged (or archived) modules.
 * Resolves the tenant override first, then the platform default, and renders
 * the 404 page when the module is off, so an archived screen cannot be
 * reached by typing its URL.
 */
export async function requireFeature(key: FeatureFlagKey): Promise<void> {
  const tenant = await getTenantProfile();
  if (!isFeatureEnabled(key, tenant?.featureFlags ?? {})) notFound();
}
