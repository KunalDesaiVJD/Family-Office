import { describe, expect, it } from "vitest";

import { buildTaxView, parseTaxParams, TAX_PAGE_ROWS } from "@/lib/tax/taxView";
import type { ClosedLot, NormalizedTrade, OpenLot } from "@/lib/portfolio/types";

const closed = (i: number, owner: string, fy: string, gain: number): ClosedLot =>
  ({
    accountOwner: owner, financialYear: fy, panId: "P", brokerAccountId: "B", clientCode: "C", tradingSymbol: `S${i}`,
    isin: `I${i}`, gainType: gain > 0 ? "LTCG" : "STCG", realisedGainLoss: gain, allocatedBuyCharges: 1, allocatedSellCharges: 1,
    sellDate: `2025-01-${String((i % 28) + 1).padStart(2, "0")}`, buyDate: "2024-01-01",
  }) as unknown as ClosedLot;

describe("buildTaxView", () => {
  const lots = Array.from({ length: 250 }, (_, i) => closed(i, i % 2 ? "A" : "B", "FY2024-25", i % 3 ? 10 : -5));
  const input = { closedLots: lots, openLots: [] as OpenLot[], holdings: [], trades: [] as NormalizedTrade[] };

  it("pages rows but totals over the full filtered set", () => {
    const v = buildTaxView(input, {});
    expect(v.closedLots).toHaveLength(TAX_PAGE_ROWS);
    expect(v.totals.closedLots).toBe(250);
    expect(v.kpi.closedLots).toBe(250);
    expect(v.kpi.charges).toBe(500);
  });

  it("filters on the server", () => {
    const v = buildTaxView(input, { owner: "A" });
    expect(v.totals.closedLots).toBe(125);
    expect(v.closedLots.every((l) => l.accountOwner === "A")).toBe(true);
    expect(v.options.owner).toEqual(["A", "B"]);
  });

  it("parses params", () => {
    expect(parseTaxParams({ owner: "A", fy: "all", rows: "500" })).toEqual({ filters: { owner: "A" }, limit: 500 });
    expect(parseTaxParams({ rows: "abc" }).limit).toBe(TAX_PAGE_ROWS);
  });
});
