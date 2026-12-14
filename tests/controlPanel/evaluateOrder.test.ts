import { describe, expect, it } from "vitest";

import {
  canApproveOrder,
  checkersRequired,
  evaluateOrder,
  matchPolicy,
} from "@/lib/controlPanel/evaluateOrder";
import { approvalPolicies, permissionGrants } from "../fixtures/controlPanel";
import type { OrderIntent } from "@/types/controlPanel";

const order = (over: Partial<OrderIntent> = {}): OrderIntent => ({
  userId: "usr_neha",
  brokerAccountId: "brk_ang_neha",
  segment: "equity_cash",
  orderValue: 100_000,
  submittedAt: "10:30",
  turnoverToday: 0,
  ...over,
});

describe("evaluateOrder", () => {
  it("auto-approves a small cash order", () => {
    const d = evaluateOrder(order(), permissionGrants, approvalPolicies);
    expect(d).toMatchObject({ allowed: true, requirement: "auto_approve", matchedPolicyId: "pol_default" });
  });

  it("needs one checker for cash at or above 5 lakh", () => {
    const d = evaluateOrder(order({ orderValue: 500_000 }), permissionGrants, approvalPolicies);
    expect(d.requirement).toBe("one_checker");
  });

  it("needs two checkers for cash at or above 50 lakh", () => {
    const d = evaluateOrder(
      order({ userId: "usr_kunal", orderValue: 6_000_000 }),
      permissionGrants,
      approvalPolicies,
    );
    expect(d).toMatchObject({ allowed: true, requirement: "two_checkers" });
  });

  it("needs a checker for every derivatives and commodity order", () => {
    for (const segment of ["equity_derivatives", "currency_derivatives", "commodity"] as const) {
      const d = evaluateOrder(order({ segment, orderValue: 1_000 }), permissionGrants, approvalPolicies);
      expect(d.requirement).toBe("one_checker");
    }
  });

  it("blocks users without a create grant", () => {
    const d = evaluateOrder(order({ userId: "usr_vijay" }), permissionGrants, approvalPolicies);
    expect(d.allowed).toBe(false);
  });

  it("ignores inactive grants", () => {
    const d = evaluateOrder(order({ userId: "usr_accts" }), permissionGrants, approvalPolicies);
    expect(d.allowed).toBe(false);
  });

  it("enforces per-order, daily turnover and time-window limits", () => {
    expect(evaluateOrder(order({ orderValue: 3_000_000 }), permissionGrants, approvalPolicies).allowed).toBe(false);
    expect(
      evaluateOrder(order({ orderValue: 2_000_000, turnoverToday: 9_000_000 }), permissionGrants, approvalPolicies).allowed,
    ).toBe(false);
    expect(evaluateOrder(order({ submittedAt: "08:00" }), permissionGrants, approvalPolicies).allowed).toBe(false);
  });

  it("blocks when no policy matches", () => {
    const d = evaluateOrder(order(), permissionGrants, []);
    expect(d).toMatchObject({ allowed: false, requirement: "block" });
  });

  it("honours an explicit block policy", () => {
    const d = evaluateOrder(order(), permissionGrants, [
      { ...approvalPolicies[0], id: "pol_freeze", priority: 1, segment: null, minOrderValue: null, requirement: "block" },
    ]);
    expect(d).toMatchObject({ allowed: false, matchedPolicyId: "pol_freeze" });
  });
});

describe("matchPolicy", () => {
  it("uses priority order, not array order", () => {
    const reversed = [...approvalPolicies].reverse();
    expect(matchPolicy(reversed, order({ orderValue: 6_000_000 }))?.id).toBe("pol_cash_large");
  });
});

describe("canApproveOrder", () => {
  it("never lets the maker approve their own order", () => {
    expect(canApproveOrder("usr_kunal", order({ userId: "usr_kunal" }), permissionGrants)).toBe(false);
  });

  it("lets a granted checker approve someone else's order once", () => {
    expect(canApproveOrder("usr_vijay", order(), permissionGrants)).toBe(true);
    expect(canApproveOrder("usr_vijay", order(), permissionGrants, ["usr_vijay"])).toBe(false);
  });

  it("refuses users without an approve grant", () => {
    expect(canApproveOrder("usr_accts", order(), permissionGrants)).toBe(false);
  });
});

describe("checkersRequired", () => {
  it("maps requirements to checker counts", () => {
    expect(checkersRequired("auto_approve")).toBe(0);
    expect(checkersRequired("one_checker")).toBe(1);
    expect(checkersRequired("two_checkers")).toBe(2);
  });
});
