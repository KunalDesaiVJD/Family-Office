import type { Metadata } from "next";

import { Button, MetricCard, PageHeader } from "@/components/ui";
import { Icon } from "@/components/icons";
import { InsuranceBoard } from "@/components/insurance/InsuranceBoard";
import { ROUTES } from "@/config/routes";
import { formatCompactINR } from "@/lib/format";
import { listInsurancePolicies, premiumsDueWithin } from "@/server/data/insurance";

export const metadata: Metadata = { title: "Insurance Vault" };

export default async function InsuranceVaultPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p: openId } = await searchParams;
  const policies = await listInsurancePolicies();
  const inForce = policies.filter((p) => p.status === "active" || p.status === "grace");
  const due90 = premiumsDueWithin(policies, 90);
  const attention = policies.filter((p) => p.status === "grace" || p.status === "lapsed").length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Wealth"
        title="Insurance Vault"
        description="Every family policy with its cover, premium dates and nominee. Open a policy to see its details or mark a premium paid."
        actions={
          <>
            <Button variant="outline" size="md" href={`${ROUTES.insuranceVault}/export`} download leftIcon={<Icon name="download" size={16} />}>
              Export
            </Button>
            <Button size="md" href={ROUTES.masters.insurancePolicies} leftIcon={<Icon name="plus" size={16} />}>
              Add policy
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <MetricCard label="Total cover" value={formatCompactINR(inForce.reduce((t, p) => t + p.sumAssured, 0))} sublabel={`${inForce.length} policies in force`} icon={<Icon name="insurance" size={18} />} />
        <MetricCard label="Premium per year" value={formatCompactINR(inForce.reduce((t, p) => t + p.annualPremium, 0))} sublabel="All policies in force" />
        <MetricCard label="Due in 90 days" value={formatCompactINR(due90.reduce((t, p) => t + p.annualPremium, 0))} sublabel={`${due90.length} premiums`} tone={due90.length ? "warning" : "default"} />
        <MetricCard label="Grace or lapsed" value={String(attention)} sublabel={attention ? "Pay to restore cover" : "None"} tone={attention ? "negative" : "default"} />
      </div>

      <InsuranceBoard key={openId} policies={policies} openId={openId} />
    </div>
  );
}
