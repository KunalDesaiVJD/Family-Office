import { describe, expect, it } from "vitest";

import { fifoSale, matchLots, splitByTerm, type BuyLot } from "@/lib/portfolio/holdingLots";

const t = (buyDate: string, quantity: number, price = 100): BuyLot => ({ buyDate, quantity, price, source: "trade" });
const o = (buyDate: string, quantity: number, price = 50): BuyLot => ({ buyDate, quantity, price, source: "opening" });

describe("matchLots", () => {
  it("keeps book lots that equal Angel's quantity", () => {
    const r = matchLots(30, [t("2026-05-01", 10), t("2026-06-01", 20)], []);
    expect(r.lots.map((l) => l.quantity)).toEqual([10, 20]);
    expect(r.unknownQuantity).toBe(0);
  });

  it("removes a missing sale from the oldest lots first", () => {
    const r = matchLots(15, [t("2026-06-01", 20), t("2026-05-01", 10)], []);
    expect(r.lots).toEqual([t("2026-06-01", 15)]);
  });

  it("fills a shortfall from the newest opening positions, then marks the rest unknown", () => {
    const r = matchLots(50, [t("2026-05-01", 10)], [o("2020-01-01", 5), o("2023-03-01", 20)]);
    expect(r.lots.map((l) => [l.buyDate, l.quantity])).toEqual([
      ["2020-01-01", 5],
      ["2023-03-01", 20],
      ["2026-05-01", 10],
    ]);
    expect(r.unknownQuantity).toBe(15);
    expect(matchLots(12, [t("2026-05-01", 10)], [o("2020-01-01", 5), o("2023-03-01", 20)]).lots[0]).toEqual(o("2023-03-01", 2));
  });
});

describe("splitByTerm", () => {
  it("splits on the more-than-12-months rule", () => {
    const s = splitByTerm([t("2025-12-14", 10, 100), t("2025-12-15", 4, 200)], "2026-12-15");
    expect(s.longQuantity).toBe(10);
    expect(s.longCost).toBe(1000);
    expect(s.shortQuantity).toBe(4);
    expect(s.nextLongTermOn).toBe("2026-12-16");
  });
});

describe("fifoSale", () => {
  it("sells unknown shares first, then the oldest lots", () => {
    const lots = [t("2026-06-01", 10, 200), t("2025-01-01", 10, 100)];
    const s = fifoSale(lots, 5, 18, "2026-12-15", 300);
    expect(s.unknownQuantity).toBe(5);
    expect(s.longQuantity).toBe(10);
    expect(s.longGain).toBe(2000);
    expect(s.shortQuantity).toBe(3);
    expect(s.shortGain).toBe(300);
  });
});
