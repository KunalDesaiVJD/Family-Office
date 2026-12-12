import { notFound } from "next/navigation";

import { isFeatureEnabled } from "@/config/features";
import { tenant } from "@/data/tenant";
import type { FeatureFlagKey } from "@/types/tenant";

/**
 * Server-side route guard for feature-flagged (or archived) modules.
 * Resolves the tenant override first, then the platform default, and renders
 * the 404 page when the module is off — so an archived screen cannot be
 * reached by typing its URL.
 */
export function requireFeature(key: FeatureFlagKey): void {
  if (!isFeatureEnabled(key, tenant.featureFlags)) notFound();
}
