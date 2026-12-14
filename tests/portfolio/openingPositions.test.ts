import { describe, expect, it } from "vitest";

import { parseLotDate, parseOpeningLines } from "@/lib/portfolio/openingPositions";

const asOf = new Date(Date.UTC(2026, 11, 14));

describe("parseLotDate", () => {
  it("reads ISO and Indian formats", () => {
    expect(parseLotDate("2024-03-05")?.toISOString().slice(0, 10)).toBe("2024-03-05");
    expect(parseLotDate("05/03/2024")?.toISOString().slice(0, 10)).toBe("2024-03-05");
    expect(parseLotDate("5-3-2024")?.toISOString().slice(0, 10)).toBe("2024-03-05");
  });
  it("rejects impossible dates", () => {
    expect(parseLotDate("31/02/2024")).toBeNull();
    expect(parseLotDate("yesterday")).toBeNull();
  });
});

describe("parseOpeningLines", () => {
  it("parses comma and tab lines, skips a header, keeps ISIN", () => {
    const r = parseOpeningLines("Symbol,Qty,Cost,Date\nsbin, 10, 512.50, 2023-04-01\nTCS\t2\t3,450.00\t01/06/2022\tINE467B01029", asOf);
    expect(r.errors).toEqual([]);
    expect(r.lots).toHaveLength(2);
    expect(r.lots[0]).toMatchObject({ symbol: "SBIN", quantity: 10, costPerUnit: 512.5, isin: null });
    expect(r.lots[1]).toMatchObject({ symbol: "TCS", quantity: 2, costPerUnit: 3450, isin: "INE467B01029" });
  });
  it("reports bad lines by number", () => {
    const r = parseOpeningLines("SBIN,0,500,2023-01-01\nINFY,5,1500,2027-01-01\nHDFC,5,abc,2023-01-01\nX", asOf);
    expect(r.lots).toHaveLength(0);
    expect(r.errors).toHaveLength(4);
    expect(r.errors[1]).toContain("Line 2");
  });
});
