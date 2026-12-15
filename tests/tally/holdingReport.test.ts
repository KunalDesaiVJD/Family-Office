import { describe, expect, it } from "vitest";
import { parseHoldingReport } from "../../apps/api/src/importers/holdingReport";

const line = (y: number, ...cells: [number, string][]) => ({ page: 1, y, cells: cells.map(([x, text]) => ({ x, text })) });

describe("Angel DP holding report", () => {
  it("reads client, period end and closing quantity per scrip", () => {
    const r = parseHoldingReport([
      line(1, [27, "Trading Code"], [85, ":"], [111, "X10001"]),
      line(2, [26, "Statement of DP Transaction Cum Holding for the Period : 2026-04-01 TO 2026-12-14"]),
      line(3, [23, "INE002A01018"], [97, "RELIANCE INDUS-EQ"]),
      line(4, [385, "OPENING BALANCE"], [481, "0.0000"], [532, "0.0000"], [588, "450.0000"], [675, "0000"]),
      line(5, [387, "CLOSING BALANCE"], [481, "0.0000"], [532, "0.0000"], [588, "500.0000"], [646, "641100.0000"]),
      line(6, [23, "INE00GO01025"], [97, "LEAP INDIA-EQ"]),
      line(7, [387, "CLOSING BALANCE"], [481, "0.0000"], [532, "0.0000"], [598, "0.0000"], [675, "0000"]),
    ] as never);
    expect(r).toEqual({
      clientCode: "X10001",
      asOf: "2026-12-14",
      rows: [
        { isin: "INE002A01018", name: "RELIANCE INDUS-EQ", quantity: 500, value: 641100 },
        { isin: "INE00GO01025", name: "LEAP INDIA-EQ", quantity: 0, value: 0 },
      ],
    });
  });
});
