import { describe, expect, it } from "vitest";

import {
  capitalGainsTax,
  HARVEST_RULES_FY2026_27 as R,
  planHarvest,
  roundTripCharges,
  type HarvestPosition,
  type Taxpayer,
} from "@/lib/tax/harvest";

const noCess = { ...R, cess: 0 };

describe("capitalGainsTax", () => {
  it("taxes STCG at 20% and LTCG at 12.5% above 1.25 lakh", () => {
    const t = capitalGainsTax({ st: 100_000, lt: 225_000 }, noCess);
    expect(t.tax).toBe(20_000 + 12_500);
    expect(t.exemptionLeft).toBe(0);
  });
  it("sets short-term loss against long-term gain, never long-term loss against short-term gain", () => {
    expect(capitalGainsTax({ st: -50_000, lt: 300_000 }, noCess).taxableLt).toBe(125_000);
    const t = capitalGainsTax({ st: 80_000, lt: -40_000 }, noCess);
    expect(t.tax).toBe(16_000);
    expect(t.carryForward).toBe(40_000);
  });
  it("adds surcharge and cess", () => {
    expect(capitalGainsTax({ st: 100_000, lt: 0 }, { ...R, surcharge: 0.15 }).tax).toBeCloseTo(20_000 * 1.15 * 1.04, 2);
  });
});

describe("roundTripCharges", () => {
  it("includes STT and Angel's uncapped 0.1% brokerage on both legs (about 0.48% of value)", () => {
    const c = roundTripCharges(100_000);
    expect(c.stt).toBe(200);
    expect(c.total).toBeGreaterThan(450);
    expect(c.total).toBeLessThan(520);
  });
});

const tp = (key: string, st: number, lt: number): Taxpayer => ({ key, name: key, pan: key, realised: { st, lt } });
const pos = (key: string, taxpayer: string, price: number, lots: [string, number, number][], blocked?: string): HarvestPosition => ({
  key,
  taxpayer,
  brokerAccountId: `acc-${taxpayer}`,
  account: taxpayer,
  symbol: key,
  isin: key,
  price,
  lots: lots.map(([buyDate, quantity, costPerShare]) => ({ buyDate, quantity, costPerShare })),
  blocked,
});

describe("planHarvest", () => {
  const asOf = "2026-12-15";

  it("books just enough short-term loss to wipe out STCG", () => {
    const plan = planHarvest([tp("A", 50_000, 0)], [pos("LOSS", "A", 100, [["2026-06-01", 2_000, 150]])], asOf, { useExemption: false, rules: noCess });
    const s = plan.taxpayers[0].suggestions[0];
    expect(s.kind).toBe("BOOK_LOSS");
    expect(s.quantity).toBe(1_000); // 1,000 x Rs 50 loss = Rs 50,000
    expect(plan.taxpayers[0].after.tax).toBe(0);
    expect(s.taxSaved).toBe(10_000);
    expect(s.netBenefit).toBeLessThan(10_000);
  });

  it("follows FIFO: a loss in a newer lot is only reachable through the older lots", () => {
    const p = pos("MIX", "A", 100, [["2026-05-01", 100, 50], ["2026-07-01", 1_000, 200]]);
    const plan = planHarvest([tp("A", 60_000, 0)], [p], asOf, { useExemption: false, rules: noCess });
    const s = plan.taxpayers[0].suggestions[0];
    // First 100 shares gain 5,000; each later share loses 100. Need 65,000 of loss: 100 + 650.
    expect(s.quantity).toBe(750);
    expect(s.stGain).toBe(-60_000);
  });

  it("uses the LTCG exemption with long-term gains", () => {
    const plan = planHarvest([tp("A", 0, 25_000)], [pos("GAIN", "A", 300, [["2024-01-10", 2_000, 200]])], asOf, { rules: noCess });
    const s = plan.taxpayers[0].suggestions[0];
    expect(s.kind).toBe("USE_EXEMPTION");
    expect(s.ltGain).toBe(100_000); // fills the remaining 1,00,000 exactly
    expect(s.quantity).toBe(1_000);
    expect(s.taxSaved).toBe(0);
    expect(s.futureTaxAvoided).toBe(12_500);
  });

  it("keeps taxpayers separate and skips blocked positions", () => {
    const plan = planHarvest(
      [tp("A", 50_000, 0), tp("B", 0, 0)],
      [pos("L1", "B", 100, [["2026-06-01", 2_000, 150]]), pos("L2", "A", 100, [["2026-06-01", 2_000, 150]], "Books differ from Angel")],
      asOf,
      { useExemption: false },
    );
    expect(plan.taxpayers.every((t) => t.suggestions.length === 0)).toBe(true);
    expect(plan.blocked).toHaveLength(1);
  });

  it("does not suggest a sale whose charges exceed the saving", () => {
    const plan = planHarvest([tp("A", 100, 0)], [pos("TINY", "A", 1_000, [["2026-06-01", 10, 1_010]])], asOf, { useExemption: false });
    expect(plan.taxpayers[0].suggestions).toHaveLength(0);
  });
});

import { openHoldingRows } from "@/lib/brokerImport/taxPnl";
import { simulateSale, startingPosition, taxYearEnd } from "@/lib/tax/harvest";

describe("Angel tax P&L open holdings", () => {
  const sheet = {
    name: "Equity+Bonds+SGB Trade Details",
    rows: [
      ["Delivery P&L"],
      ["ISIN", "Scrip Name", "Qty", "Buy Date", "Sell Date", "Avg Buy Price", "Buy Value"],
      ["INE1", "ABC", 10, "01/05/2026", "01/06/2026", 1, 10],
      [],
      ["Open Holdings as of 01/12/2026"],
      ["ISIN", "Scrip Name", "Quantity", "Avg Buy Price", "Buy Value", "Charges and Statutory Levies", "STT", "Closing rate", "Turnover", "Short term Unrealised P&L", "Long term Unrealised P&L"],
      ["INE002A01018", "RELIANCE", 450, 1200, 540000, 0, 0, 1500, 0, 3000, 120000],
      [],
      ["Qty Breakup"],
      ["ISIN", "Scrip Name", "Total Qty", "DP Qty", "Pool Qty", "CUSPA Qty", "MTF Qty", "Pledge Qty", "Long term quantity", "Short term quantity"],
      ["INE002A01018", "RELIANCE", 450, 450, 0, 0, 0, 0, 400, 50],
    ],
  };
  it("reads quantity, closing rate and the long/short split", () => {
    const [h] = openHoldingRows(sheet);
    expect(h).toMatchObject({ asOf: "2026-12-01", isin: "INE002A01018", quantity: 450, closingRate: 1500, ltQty: 400, stQty: 50, ltUnrealised: 120000 });
  });
});

describe("advanced planning", () => {
  it("knows the tax year end", () => {
    expect(taxYearEnd("2026-12-15")).toBe("2027-03-31");
    expect(taxYearEnd("2027-02-01")).toBe("2027-03-31");
  });
  it("applies brought-forward losses and outside gains", () => {
    const s = startingPosition({ key: "A", name: "A", pan: "", realised: { st: 100, lt: 50 }, adjust: { bfStLoss: 30, bfLtLoss: 10, otherSt: 5, otherLt: 0 } });
    expect(s).toEqual({ st: 75, lt: 40 });
  });
  it("treats undated Angel lots by their stated term and simulates a later sale date", () => {
    const p = pos("X", "A", 200, [["2026-06-01", 100, 100]]);
    p.lots.unshift({ buyDate: null, term: "LT", quantity: 50, costPerShare: 50 });
    const now = simulateSale({ st: 0, lt: 0 }, p, 150, 200, "2026-12-15", noCess);
    expect(now.ltGain).toBe(7_500);
    expect(now.stGain).toBe(10_000);
    const later = simulateSale({ st: 0, lt: 0 }, p, 150, 200, "2027-06-02", noCess);
    expect(later.stGain).toBe(0);
    expect(later.ltGain).toBe(17_500);
  });
});
