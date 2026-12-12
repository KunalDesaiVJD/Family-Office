// Control panel: who may trade which account and segment, and which orders
// need approval. Mirrors the PermissionGrant / ApprovalPolicy Prisma models.

export type TradingSegment =
  | "equity_cash"
  | "equity_derivatives"
  | "currency_derivatives"
  | "commodity";

export type ApprovalRequirement =
  | "auto_approve"
  | "one_checker"
  | "two_checkers"
  | "block";

export interface PermissionGrant {
  id: string;
  tenantId: string;
  userId: string;
  /** null = every broker account in the tenant. */
  brokerAccountId: string | null;
  /** null = every segment. */
  segment: TradingSegment | null;
  canCreate: boolean;
  canApprove: boolean;
  canModify: boolean;
  canCancel: boolean;
  /** Rupees; null = no per-order cap. */
  maxOrderValue: number | null;
  /** Rupees; null = no daily cap. */
  maxDailyTurnover: number | null;
  /** "HH:MM" IST; null = exchange hours apply. */
  windowStart: string | null;
  windowEnd: string | null;
  active: boolean;
}

export interface ApprovalPolicy {
  id: string;
  tenantId: string;
  name: string;
  /** Lower number is checked first; the first match wins. */
  priority: number;
  brokerAccountId: string | null;
  segment: TradingSegment | null;
  /** Rupees; the policy matches orders at or above this value. */
  minOrderValue: number | null;
  requirement: ApprovalRequirement;
  active: boolean;
}

/** The order as the control panel sees it before it is sent anywhere. */
export interface OrderIntent {
  userId: string;
  brokerAccountId: string;
  segment: TradingSegment;
  /** Quantity x limit price, in rupees. */
  orderValue: number;
  /** "HH:MM" IST at the time the ticket is submitted. */
  submittedAt: string;
  /** Value this user has already sent today on this account, in rupees. */
  turnoverToday: number;
}

export interface OrderDecision {
  /** False when the user may not place this order at all. */
  allowed: boolean;
  requirement: ApprovalRequirement;
  matchedPolicyId: string | null;
  /** Human-readable reasons, for the ticket and the audit log. */
  reasons: string[];
}
