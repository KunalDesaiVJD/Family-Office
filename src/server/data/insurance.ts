import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, lower, num } from "./mappers";
import type { InsurancePolicy } from "@/types";

export function listInsurancePolicies(): Promise<InsurancePolicy[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().insurancePolicy.findMany({
      where: { tenantId },
      orderBy: [{ premiumDueDate: "asc" }, { insuredName: "asc" }],
    });
    return rows.map((p) => ({
      id: p.id,
      tenantId: p.tenantId,
      memberId: p.memberId ?? "",
      insuredName: p.insuredName,
      insurer: p.insurer,
      policyNo: p.policyNo,
      type: lower(p.type),
      sumAssured: num(p.sumAssured),
      annualPremium: num(p.annualPremium),
      premiumDueDate: day(p.premiumDueDate),
      status: lower(p.status),
      nominee: p.nominee ?? "",
    }));
  });
}

/** Active or in-grace policies whose premium falls due within `days` of today. */
export function premiumsDueWithin(policies: InsurancePolicy[], days = 45): InsurancePolicy[] {
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  return policies
    .filter((p) => p.status === "active" || p.status === "grace")
    .filter((p) => p.premiumDueDate && p.premiumDueDate >= today && p.premiumDueDate <= cutoff)
    .sort((a, b) => a.premiumDueDate.localeCompare(b.premiumDueDate));
}
