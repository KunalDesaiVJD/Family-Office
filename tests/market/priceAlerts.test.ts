import { describe, expect, it } from "vitest";

import { alertProblem, alertReached, describeAlert } from "@/lib/market/priceAlerts";

describe("price alerts", () => {
  it("triggers above at or over the level", () => {
    expect(alertReached("ABOVE", 100, 99.95)).toBe(false);
    expect(alertReached("ABOVE", 100, 100)).toBe(true);
    expect(alertReached("ABOVE", 100, 101)).toBe(true);
  });

  it("triggers below at or under the level", () => {
    expect(alertReached("BELOW", 100, 100.05)).toBe(false);
    expect(alertReached("BELOW", 100, 100)).toBe(true);
  });

  it("never triggers on a missing price", () => {
    expect(alertReached("BELOW", 100, 0)).toBe(false);
    expect(alertReached("ABOVE", 0, 50)).toBe(false);
  });

  it("describes and validates", () => {
    expect(describeAlert("TCS", "ABOVE", 4320)).toBe("TCS at or above 4,320.00");
    expect(alertProblem(0, 100)).toMatch(/above zero/);
    expect(alertProblem(200, 100)).toMatch(/50%/);
    expect(alertProblem(110, 100)).toBeNull();
  });
});
