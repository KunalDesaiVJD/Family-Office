import type {
  ApprovalPolicy,
  PermissionGrant,
  TradingSegment,
} from "@/types/controlPanel";
import { TENANT_ID } from "./tenant";

// Starting control-panel rules from the approved plan. Every value here is a
// default an admin can change; none is hard-coded in the order flow.

export const SEGMENT_LABELS: Record<TradingSegment, string> = {
  equity_cash: "Equity cash",
  equity_derivatives: "Equity F&O",
  currency_derivatives: "Currency",
  commodity: "Commodity",
};

const base = {
  tenantId: TENANT_ID,
  canModify: false,
  canCancel: false,
  maxOrderValue: null,
  maxDailyTurnover: null,
  windowStart: null,
  windowEnd: null,
  active: true,
} satisfies Partial<PermissionGrant>;

export const permissionGrants: PermissionGrant[] = [
  {
    ...base,
    id: "grt_neha_all",
    userId: "usr_neha",
    brokerAccountId: null,
    segment: null,
    canCreate: true,
    canModify: true,
    canCancel: true,
    canApprove: false,
    maxOrderValue: 2_500_000,
    maxDailyTurnover: 10_000_000,
    windowStart: "09:15",
    windowEnd: "23:30",
  },
  {
    ...base,
    id: "grt_vijay_approve",
    userId: "usr_vijay",
    brokerAccountId: null,
    segment: null,
    canCreate: false,
    canApprove: true,
  },
  {
    ...base,
    id: "grt_kunal_all",
    userId: "usr_kunal",
    brokerAccountId: null,
    segment: null,
    canCreate: true,
    canModify: true,
    canCancel: true,
    canApprove: true,
  },
  {
    ...base,
    id: "grt_accts_none",
    userId: "usr_accts",
    brokerAccountId: null,
    segment: null,
    canCreate: false,
    canApprove: false,
    active: false,
  },
];

export const approvalPolicies: ApprovalPolicy[] = [
  {
    id: "pol_cash_large",
    tenantId: TENANT_ID,
    name: "Equity cash at or above ₹50 lakh",
    priority: 10,
    brokerAccountId: null,
    segment: "equity_cash",
    minOrderValue: 5_000_000,
    requirement: "two_checkers",
    active: true,
  },
  {
    id: "pol_cash_mid",
    tenantId: TENANT_ID,
    name: "Equity cash at or above ₹5 lakh",
    priority: 20,
    brokerAccountId: null,
    segment: "equity_cash",
    minOrderValue: 500_000,
    requirement: "one_checker",
    active: true,
  },
  {
    id: "pol_fo",
    tenantId: TENANT_ID,
    name: "Every equity F&O order",
    priority: 30,
    brokerAccountId: null,
    segment: "equity_derivatives",
    minOrderValue: null,
    requirement: "one_checker",
    active: true,
  },
  {
    id: "pol_currency",
    tenantId: TENANT_ID,
    name: "Every currency order",
    priority: 40,
    brokerAccountId: null,
    segment: "currency_derivatives",
    minOrderValue: null,
    requirement: "one_checker",
    active: true,
  },
  {
    id: "pol_commodity",
    tenantId: TENANT_ID,
    name: "Every commodity order",
    priority: 50,
    brokerAccountId: null,
    segment: "commodity",
    minOrderValue: null,
    requirement: "one_checker",
    active: true,
  },
  {
    id: "pol_default",
    tenantId: TENANT_ID,
    name: "Small equity cash orders",
    priority: 100,
    brokerAccountId: null,
    segment: "equity_cash",
    minOrderValue: null,
    requirement: "auto_approve",
    active: true,
  },
];
