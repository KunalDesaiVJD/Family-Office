import { describe, expect, it } from "vitest";
import {
  mapAngelStatus,
  orderTagFor,
  rejectionReasonFor,
  segmentForExchange,
  tickSizeInRupees,
  validateTicket,
} from "@/lib/trading/angelRules";

describe("angel rules", () => {
  it("maps exchanges to segments", () => {
    expect(segmentForExchange("NSE")).toBe("EQUITY_CASH");
    expect(segmentForExchange("nfo")).toBe("EQUITY_DERIVATIVES");
    expect(segmentForExchange("CDS")).toBe("CURRENCY_DERIVATIVES");
    expect(segmentForExchange("MCX")).toBe("COMMODITY");
    expect(segmentForExchange("XYZ")).toBeNull();
  });

  it("accepts a valid limit order", () => {
    expect(
      validateTicket({ segment: "EQUITY_CASH", productType: "DELIVERY", quantity: 10, limitPrice: 194.55, lotSize: 1, tickSize: 0.05 }),
    ).toEqual([]);
  });

  it("rejects bad lots, ticks, products and missing prices", () => {
    const errors = validateTicket({ segment: "EQUITY_DERIVATIVES", productType: "DELIVERY", quantity: 70, limitPrice: 101.03, lotSize: 75, tickSize: 0.05 });
    expect(errors).toHaveLength(3);
    expect(validateTicket({ segment: "EQUITY_CASH", productType: "DELIVERY", quantity: 1, limitPrice: 0, lotSize: 1, tickSize: 0.05 })[0]).toMatch(/limit price/);
  });

  it("converts tick size from paise", () => {
    expect(tickSizeInRupees(5)).toBeCloseTo(0.05);
    expect(tickSizeInRupees(0.25)).toBeCloseTo(0.0025);
    expect(tickSizeInRupees(0)).toBe(0.05);
  });

  it("keeps the order tag under 20 characters", () => {
    expect(orderTagFor("clx1234567890abcdefghijkl").length).toBeLessThan(20);
  });

  it("maps Angel statuses", () => {
    expect(mapAngelStatus("complete", 10, 10)).toBe("EXECUTED");
    expect(mapAngelStatus("rejected", 0, 10)).toBe("REJECTED");
    expect(mapAngelStatus("cancelled", 0, 10)).toBe("CANCELLED");
    expect(mapAngelStatus("cancelled", 4, 10)).toBe("CANCELLED");
    expect(mapAngelStatus("open", 4, 10)).toBe("PARTIALLY_FILLED");
    expect(mapAngelStatus("trigger pending", 0, 10)).toBe("PLACED");
  });

  it("classifies rejection text", () => {
    expect(rejectionReasonFor("Your order has been rejected due to Insufficient Funds.")).toBe("INSUFFICIENT_FUNDS");
    expect(rejectionReasonFor("Price is out of the circuit limit")).toBe("PRICE_BAND");
    expect(rejectionReasonFor("something odd")).toBe("OTHER");
  });
});
