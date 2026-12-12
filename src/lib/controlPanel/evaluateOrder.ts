// Pure control-panel rules. The backend runs the same logic before any order
// leaves the office server; the UI uses it to explain decisions up front.

import type {
  ApprovalPolicy,
  OrderDecision,
  OrderIntent,
  PermissionGrant,
  TradingSegment,
} from "@/types/controlPanel";

/** Grants that cover this user, account and segment. */
export function matchingGrants(
  grants: readonly PermissionGrant[],
  userId: string,
  brokerAccountId: string,
  segment: TradingSegment,
): PermissionGrant[] {
  return grants.filter(
    (g) =>
      g.active &&
      g.userId === userId &&
      (g.brokerAccountId === null || g.brokerAccountId === brokerAccountId) &&
      (g.segment === null || g.segment === segment),
  );
}

function withinWindow(grant: PermissionGrant, at: string): boolean {
  if (grant.windowStart && at < grant.windowStart) return false;
  if (grant.windowEnd && at > grant.windowEnd) return false;
  return true;
}

function underCap(cap: number | null, value: number): boolean {
  return cap === null || value <= cap;
}

/** The first active policy, by priority, that matches the order. */
export function matchPolicy(
  policies: readonly ApprovalPolicy[],
  order: Pick<OrderIntent, "brokerAccountId" | "segment" | "orderValue">,
): ApprovalPolicy | null {
  const sorted = [...policies]
    .filter((p) => p.active)
    .sort((a, b) => a.priority - b.priority);
  return (
    sorted.find(
      (p) =>
        (p.brokerAccountId === null ||
          p.brokerAccountId === order.brokerAccountId) &&
        (p.segment === null || p.segment === order.segment) &&
        (p.minOrderValue === null || order.orderValue >= p.minOrderValue),
    ) ?? null
  );
}

/**
 * Decide whether a user may create this order, and what approval it needs.
 * A user may create it when at least one matching grant allows creation and
 * the order fits that grant's value, turnover and time limits. With no
 * matching policy the order is blocked: nothing goes out by default.
 */
export function evaluateOrder(
  order: OrderIntent,
  grants: readonly PermissionGrant[],
  policies: readonly ApprovalPolicy[],
): OrderDecision {
  const candidates = matchingGrants(
    grants,
    order.userId,
    order.brokerAccountId,
    order.segment,
  ).filter((g) => g.canCreate);

  if (candidates.length === 0) {
    return {
      allowed: false,
      requirement: "block",
      matchedPolicyId: null,
      reasons: ["No permission to create orders on this account and segment."],
    };
  }

  const reasons: string[] = [];
  const fitting = candidates.filter((g) => {
    if (!withinWindow(g, order.submittedAt)) {
      reasons.push(`Outside the allowed trading window (${g.windowStart ?? "open"} to ${g.windowEnd ?? "close"}).`);
      return false;
    }
    if (!underCap(g.maxOrderValue, order.orderValue)) {
      reasons.push(`Order value is above this user's per-order limit.`);
      return false;
    }
    if (!underCap(g.maxDailyTurnover, order.turnoverToday + order.orderValue)) {
      reasons.push(`Order would take today's turnover above this user's daily limit.`);
      return false;
    }
    return true;
  });

  if (fitting.length === 0) {
    return {
      allowed: false,
      requirement: "block",
      matchedPolicyId: null,
      reasons: Array.from(new Set(reasons)),
    };
  }

  const policy = matchPolicy(policies, order);
  if (!policy) {
    return {
      allowed: false,
      requirement: "block",
      matchedPolicyId: null,
      reasons: ["No approval policy covers this order."],
    };
  }
  if (policy.requirement === "block") {
    return {
      allowed: false,
      requirement: "block",
      matchedPolicyId: policy.id,
      reasons: [`Blocked by policy "${policy.name}".`],
    };
  }
  return {
    allowed: true,
    requirement: policy.requirement,
    matchedPolicyId: policy.id,
    reasons: [`Policy "${policy.name}" applies.`],
  };
}

/** Checkers needed for a requirement. */
export function checkersRequired(
  requirement: OrderDecision["requirement"],
): number {
  if (requirement === "two_checkers") return 2;
  if (requirement === "one_checker") return 1;
  return 0;
}

/**
 * Whether a user may approve an order. The maker can never approve their own
 * order, and a checker cannot approve the same order twice.
 */
export function canApproveOrder(
  approverId: string,
  order: Pick<OrderIntent, "userId" | "brokerAccountId" | "segment">,
  grants: readonly PermissionGrant[],
  existingApproverIds: readonly string[] = [],
): boolean {
  if (approverId === order.userId) return false;
  if (existingApproverIds.includes(approverId)) return false;
  return matchingGrants(
    grants,
    approverId,
    order.brokerAccountId,
    order.segment,
  ).some((g) => g.canApprove);
}
