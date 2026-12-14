// Bootstrap the database with reference data only: plans, permissions, roles,
// the tenant, its feature flags, the default approval rules and the family
// account holders. No sample holdings, balances, PANs or client codes: real
// figures arrive from the Angel imports and the entry screens.
// Run with: npm run prisma:seed  (after `prisma migrate deploy`). Safe to re-run.
// Self-contained — no app imports, so it runs cleanly under tsx.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const TENANT_ID = "tnt_vjdesai";

const RESOURCES = [
  "dashboard", "family", "entities", "pan", "broker", "demat", "mutualFunds",
  "insurance", "tally", "documents", "tax", "reconciliation", "workflow", "admin",
  "billing", "audit", "trading",
];
const ACTIONS = ["view", "create", "edit", "delete", "approve", "export"];

async function main() {
  // --- Subscription plans -------------------------------------------------
  await prisma.subscriptionPlan.createMany({
    skipDuplicates: true,
    data: [
      { id: "plan_family", tier: "FAMILY", name: "Family", description: "For a single family managing consolidated wealth.", priceInr: 0, billingCycle: "ANNUAL", features: ["brokerHub", "mutualFunds", "tallySync", "insuranceVault", "documentVault", "taxCentre", "reconciliation", "workflow", "masterData"], maxUsers: 5, maxEntities: 10, maxConnectors: 6, auditRetentionMonths: 24 },
      { id: "plan_office", tier: "OFFICE", name: "Family Office", description: "For multi-entity family offices with governance controls.", priceInr: 0, billingCycle: "ANNUAL", features: ["brokerHub", "mutualFunds", "tallySync", "insuranceVault", "documentVault", "taxCentre", "reconciliation", "workflow", "masterData", "billing", "ssoEnforcement"], maxUsers: 25, maxEntities: 50, maxConnectors: 12, auditRetentionMonths: 60 },
      { id: "plan_enterprise", tier: "ENTERPRISE", name: "Enterprise", description: "For multi-family offices and institutions; custom pricing.", priceInr: 0, billingCycle: "ANNUAL", features: ["brokerHub", "mutualFunds", "tallySync", "insuranceVault", "documentVault", "taxCentre", "reconciliation", "workflow", "masterData", "billing", "ssoEnforcement", "controlledTrading", "liveConnectors"], maxUsers: -1, maxEntities: -1, maxConnectors: -1, auditRetentionMonths: 120 },
    ],
  });

  // --- Permissions --------------------------------------------------------
  const permissions = RESOURCES.flatMap((r) =>
    ACTIONS.map((a) => ({ id: `perm_${r}_${a}`, key: `${r}:${a}`, resource: r, action: a })),
  );
  await prisma.permission.createMany({ skipDuplicates: true, data: permissions });

  // --- Roles --------------------------------------------------------------
  await prisma.role.createMany({
    skipDuplicates: true,
    data: [
      { id: "role_family_admin", key: "family_admin", name: "Family Admin", description: "Full access across the family office." },
      { id: "role_trader", key: "trader", name: "Trader", description: "View portfolios and raise / place controlled trade orders." },
      { id: "role_accountant", key: "accountant", name: "Accountant", description: "Manage Tally, ledgers, documents and tax records." },
      { id: "role_viewer", key: "viewer", name: "Viewer", description: "Read-only access to consolidated wealth." },
      { id: "role_reviewer", key: "reviewer", name: "Reviewer", description: "Review and approve items and read the audit trail." },
      { id: "role_developer_support", key: "developer_support", name: "Developer Support", description: "Read-only diagnostic access for platform support." },
    ],
  });

  // --- Role → permission mapping -----------------------------------------
  const rolePerms: { id: string; roleId: string; permissionId: string }[] = [];
  const grant = (roleId: string, keys: string[]) => {
    for (const k of keys) {
      const p = permissions.find((x) => x.key === k);
      if (p) rolePerms.push({ id: `rp_${roleId}_${p.id}`, roleId, permissionId: p.id });
    }
  };
  // Family Admin — all permissions.
  for (const p of permissions) rolePerms.push({ id: `rp_role_family_admin_${p.id}`, roleId: "role_family_admin", permissionId: p.id });
  grant("role_trader", ["dashboard:view", "dashboard:export", "broker:view", "demat:view", "mutualFunds:view", "trading:view", "trading:create", "reconciliation:view"]);
  grant("role_accountant", ["dashboard:view", "dashboard:export", "tally:view", "tally:create", "tally:edit", "documents:view", "documents:create", "documents:edit", "tax:view", "tax:edit", "tax:export"]);
  grant("role_viewer", ["dashboard:view", "family:view", "entities:view", "pan:view", "broker:view", "demat:view", "mutualFunds:view", "insurance:view", "tally:view", "documents:view", "tax:view", "reconciliation:view", "workflow:view"]);
  grant("role_reviewer", ["dashboard:view", "workflow:view", "workflow:approve", "audit:view", "audit:export", "reconciliation:view"]);
  grant("role_developer_support", ["dashboard:view", "admin:view", "audit:view", "workflow:view", "reconciliation:view"]);
  await prisma.rolePermission.createMany({ skipDuplicates: true, data: rolePerms });

  // --- Tenant -------------------------------------------------------------
  await prisma.tenant.upsert({
    where: { id: TENANT_ID },
    update: {},
    create: { id: TENANT_ID, name: "V J Desai Family", slug: "vj-desai-family", plan: "FAMILY", planId: "plan_family", baseCurrency: "INR", timeZone: "Asia/Kolkata", primaryContact: "", status: "ACTIVE" },
  });

  // --- Feature flags (tenant overrides) ----------------------------------
  // Mutual Funds is archived (off); trading stays off until go-live.
  await prisma.featureFlag.createMany({
    skipDuplicates: true,
    data: [
      { id: "ff_broker", tenantId: TENANT_ID, key: "brokerHub", label: "Broker Hub", enabled: true, scope: "TENANT" },
      { id: "ff_mf", tenantId: TENANT_ID, key: "mutualFunds", label: "Mutual Funds", enabled: false, scope: "TENANT" },
      { id: "ff_tally", tenantId: TENANT_ID, key: "tallySync", label: "Tally Sync", enabled: true, scope: "TENANT" },
      { id: "ff_recon", tenantId: TENANT_ID, key: "reconciliation", label: "Reconciliation Centre", enabled: true, scope: "TENANT" },
      { id: "ff_trading", tenantId: TENANT_ID, key: "controlledTrading", label: "Controlled Trading", enabled: false, scope: "TENANT" },
      { id: "ff_billing", tenantId: TENANT_ID, key: "billing", label: "Billing", enabled: false, scope: "TENANT" },
    ],
  });

  // --- Default approval rules from the approved plan ----------------------
  // First match wins; an order that matches no rule is blocked. Admins change
  // these in the Control Panel.
  await prisma.approvalPolicy.createMany({
    skipDuplicates: true,
    data: [
      { id: "pol_cash_large", tenantId: TENANT_ID, name: "Equity cash at or above Rs 50 lakh", priority: 10, segment: "EQUITY_CASH", minOrderValue: 5_000_000, requirement: "TWO_CHECKERS" },
      { id: "pol_cash_mid", tenantId: TENANT_ID, name: "Equity cash at or above Rs 5 lakh", priority: 20, segment: "EQUITY_CASH", minOrderValue: 500_000, requirement: "ONE_CHECKER" },
      { id: "pol_fo", tenantId: TENANT_ID, name: "Every equity F&O order", priority: 30, segment: "EQUITY_DERIVATIVES", requirement: "ONE_CHECKER" },
      { id: "pol_currency", tenantId: TENANT_ID, name: "Every currency order", priority: 40, segment: "CURRENCY_DERIVATIVES", requirement: "ONE_CHECKER" },
      { id: "pol_commodity", tenantId: TENANT_ID, name: "Every commodity order", priority: 50, segment: "COMMODITY", requirement: "ONE_CHECKER" },
      { id: "pol_default", tenantId: TENANT_ID, name: "Small equity cash orders", priority: 100, segment: "EQUITY_CASH", requirement: "AUTO_APPROVE" },
    ],
  });

  // --- Family account holders (the 11 Angel accounts) ---------------------
  // Relationships are relative to Vinod Desai. PANs, client codes and balances
  // are added in Master Data or arrive with the Angel imports.
  const holders: { id: string; name: string; relationship: "SELF" | "SPOUSE" | "SON" | "DAUGHTER_IN_LAW" | "GRANDSON" | "GRANDDAUGHTER" | "RELATIVE" | "HUF" }[] = [
    { id: "mem_vinod", name: "Vinod Desai", relationship: "SELF" },
    { id: "mem_vinod_huf", name: "Vinod Desai HUF", relationship: "HUF" },
    { id: "mem_ashaben", name: "Ashaben Desai", relationship: "SPOUSE" },
    { id: "mem_kunal", name: "Kunal Desai", relationship: "SON" },
    { id: "mem_kunal_huf", name: "Kunal Desai HUF", relationship: "HUF" },
    { id: "mem_dixita", name: "Dixita Desai", relationship: "DAUGHTER_IN_LAW" },
    { id: "mem_jiyana", name: "Jiyana Desai", relationship: "GRANDDAUGHTER" },
    { id: "mem_pransh", name: "Pransh Desai", relationship: "GRANDSON" },
    { id: "mem_bhavna", name: "Bhavna Desai", relationship: "RELATIVE" },
    { id: "mem_induben", name: "Induben", relationship: "RELATIVE" },
    { id: "mem_rekhaben", name: "Rekhaben", relationship: "RELATIVE" },
  ];
  await prisma.familyMember.createMany({
    skipDuplicates: true,
    data: holders.map((h) => ({ ...h, tenantId: TENANT_ID, status: "ONBOARDING" as const })),
  });

  console.log("Seed complete for V J Desai Family.");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
