import "server-only";

import { listBrokerAccounts } from "./brokers";
import { countVaultDocuments, listVaultDocuments } from "./documents";
import { listFamilyMembers } from "./family";
import { listInsurancePolicies, premiumsDueWithin } from "./insurance";
import { listOpenExceptions, listTallyCompanies } from "./tally";
import type { AllocationSlice } from "@/types/portfolio";

const sum = <T>(rows: readonly T[], pick: (row: T) => number): number =>
  rows.reduce((acc, row) => acc + pick(row), 0);

/** Everything the dashboard shows, read in parallel from the database. */
export async function getDashboardData() {
  const [members, brokerAccounts, policies, tallyCompanies, exceptions, documents, documentCount] =
    await Promise.all([
      listFamilyMembers(),
      listBrokerAccounts(),
      listInsurancePolicies(),
      listTallyCompanies(),
      listOpenExceptions(),
      listVaultDocuments(5),
      countVaultDocuments(),
    ]);

  const totalListedEquity = sum(brokerAccounts, (a) => a.equityValue);
  const brokerCash = sum(brokerAccounts, (a) => a.cashBalance);
  const activePolicies = policies.filter((p) => p.status === "active" || p.status === "grace");
  const premiumsDueSoon = premiumsDueWithin(policies, 45);
  const lastSyncedAt = brokerAccounts
    .map((a) => a.lastSyncedAt)
    .filter(Boolean)
    .sort()
    .at(-1);

  const allocation: AllocationSlice[] = [
    { label: "Listed Equity", value: totalListedEquity, color: "#2563eb" },
    { label: "Broker Cash", value: brokerCash, color: "#10b981" },
  ].filter((s) => s.value > 0);

  return {
    memberCount: members.length,
    brokerAccounts,
    tallyCompanies,
    exceptions,
    documents,
    documentCount,
    premiumsDueSoon,
    lastSyncedAt: lastSyncedAt ?? null,
    allocation,
    metrics: {
      consolidatedNetWorth: totalListedEquity + brokerCash,
      totalListedEquity,
      brokerCash,
      insuranceCover: sum(activePolicies, (p) => p.sumAssured),
      activePolicyCount: activePolicies.length,
      openExceptions: exceptions.length,
      highSeverityExceptions: exceptions.filter((e) => e.severity === "high").length,
      pendingAuthentications: brokerAccounts.filter((a) => a.pendingAuth).length,
      premiumsDue: { count: premiumsDueSoon.length, amount: sum(premiumsDueSoon, (p) => p.annualPremium) },
    },
  };
}
