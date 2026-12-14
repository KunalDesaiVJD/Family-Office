import { describe, expect, it } from "vitest";

import { averageCost, baseSymbol, isSameStock, splitQuantity } from "@/lib/portfolio/stockView";

describe("stock view", () => {
  it("treats SBIN-EQ, sbin and SBIN-BE as one share, or matches by ISIN", () => {
    expect(baseSymbol("SBIN-EQ")).toBe("SBIN");
    expect(baseSymbol(" sbin ")).toBe("SBIN");
    expect(baseSymbol("M&M-BE")).toBe("M&M");
    const key = { base: "SBIN", isins: new Set(["INE062A01020"]) };
    expect(isSameStock({ symbol: "STATE BANK", isin: "INE062A01020" }, key)).toBe(true);
    expect(isSameStock({ symbol: "SBIN-EQ" }, key)).toBe(true);
    expect(isSameStock({ symbol: "SBICARD" }, key)).toBe(false);
  });

  it("splits one order across the ticked accounts", () => {
    const sel = [
      { brokerAccountId: "a", held: 100 },
      { brokerAccountId: "b", held: 0 },
      { brokerAccountId: "c", held: 40 },
    ];
    expect(splitQuantity(sel, "HOLDING", "SELL", 0, {})).toEqual([
      { brokerAccountId: "a", quantity: 100 },
      { brokerAccountId: "c", quantity: 40 },
    ]);
    expect(splitQuantity(sel, "HOLDING", "BUY", 0, {})).toEqual([]);
    expect(splitQuantity(sel, "SAME", "BUY", 10, {}).map((l) => l.quantity)).toEqual([10, 10, 10]);
    expect(splitQuantity(sel, "CUSTOM", "SELL", 0, { a: 25.7, c: 0 })).toEqual([{ brokerAccountId: "a", quantity: 25 }]);
  });

  it("averages cost by quantity", () => {
    expect(averageCost([{ quantity: 10, price: 100 }, { quantity: 30, price: 200 }])).toBe(175);
    expect(averageCost([])).toBe(0);
  });
});
