import { describe, expect, it } from "vitest";

import { financialYearOf, isLongTerm, longTermFrom } from "@/lib/portfolio/holdingPeriod";

describe("holding period", () => {
  it("is long-term only after more than 12 months", () => {
    expect(longTermFrom("2026-01-01")).toBe("2027-01-02");
    expect(isLongTerm("2026-01-01", "2027-01-01")).toBe(false);
    expect(isLongTerm("2026-01-01", "2027-01-02")).toBe(true);
  });

  it("handles month ends and leap days", () => {
    expect(longTermFrom("2028-02-29")).toBe("2029-03-01");
    expect(longTermFrom("2025-12-31")).toBe("2027-01-01");
    // 366 days in a leap year are still not "more than 12 months" on the anniversary
    expect(isLongTerm("2027-03-01", "2028-03-01")).toBe(false);
  });

  it("names the financial year", () => {
    expect(financialYearOf("2026-04-01")).toBe("2026-27");
    expect(financialYearOf("2027-03-31")).toBe("2026-27");
    expect(financialYearOf("2026-03-31")).toBe("2025-26");
  });
});
