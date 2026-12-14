import { describe, expect, it } from "vitest";

import { mapGttStatus, validateGtt } from "@/lib/trading/gttRules";
import { haltCovers } from "@/lib/trading/killSwitch";

const base = { exchange: "NSE", productType: "DELIVERY", quantity: 10, tickSize: 0.05, ltp: 500 } as const;

describe("GTT rules", () => {
  it("accepts a sell target and stop-loss around the price", () => {
    expect(validateGtt({ ...base, side: "SELL", kind: "OCO", target: { trigger: 550, limit: 549 }, stopLoss: { trigger: 480, limit: 479 } })).toEqual([]);
  });

  it("rejects a reversed pair, off-tick prices and F&O", () => {
    expect(validateGtt({ ...base, side: "SELL", kind: "OCO", target: { trigger: 480, limit: 479 }, stopLoss: { trigger: 550, limit: 549 } })[0]).toMatch(/target trigger must be above/);
    expect(validateGtt({ ...base, side: "BUY", kind: "SINGLE", single: { trigger: 450.03, limit: 450 } })[0]).toMatch(/steps of 0.05/);
    expect(validateGtt({ ...base, exchange: "NFO", side: "BUY", kind: "SINGLE", single: { trigger: 450, limit: 450 } })[0]).toMatch(/only for NSE and BSE/);
  });

  it("requires the price between the two triggers", () => {
    expect(validateGtt({ ...base, ltp: 600, side: "SELL", kind: "OCO", target: { trigger: 550, limit: 549 }, stopLoss: { trigger: 480, limit: 479 } })[0]).toMatch(/between/);
  });

  it("maps Angel statuses", () => {
    expect(mapGttStatus("NEW")).toBe("ACTIVE");
    expect(mapGttStatus("SENTTOEXCHANGE")).toBe("TRIGGERED");
    expect(mapGttStatus("CANCELLED")).toBe("CANCELLED");
    expect(mapGttStatus("whatever")).toBeNull();
  });
});

describe("kill switch scope", () => {
  it("covers its account, or every account when family-wide, until lifted", () => {
    expect(haltCovers({ brokerAccountId: null, liftedAt: null, reason: "x" }, "a1")).toBe(true);
    expect(haltCovers({ brokerAccountId: "a2", liftedAt: null, reason: "x" }, "a1")).toBe(false);
    expect(haltCovers({ brokerAccountId: "a1", liftedAt: new Date(), reason: "x" }, "a1")).toBe(false);
  });
});
