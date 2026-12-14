import { describe, expect, it } from "vitest";

import { angelDateTime, chunk, marketHours, normalizeCandles, normalizeQuote, parseFeedTime } from "@/lib/market/marketData";

describe("market data helpers", () => {
  it("formats Angel candle dates in India time", () => {
    expect(angelDateTime(Date.UTC(2026, 11, 14, 3, 45))).toBe("2026-12-14 09:15");
  });

  it("parses Angel feed times as India time", () => {
    expect(parseFeedTime("14-Dec-2026 09:15:30")?.toISOString()).toBe("2026-12-14T03:45:30.000Z");
    expect(parseFeedTime("bad")).toBeNull();
  });

  it("knows market hours on weekdays only", () => {
    expect(marketHours(Date.UTC(2026, 11, 14, 4, 0))).toBe(true); // Mon 09:30 IST
    expect(marketHours(Date.UTC(2026, 11, 14, 2, 0))).toBe(false); // Mon 07:30 IST
    expect(marketHours(Date.UTC(2026, 11, 13, 4, 0))).toBe(false); // Sunday
  });

  it("normalises a FULL quote with depth", () => {
    const q = normalizeQuote({
      exchange: "NSE",
      tradingSymbol: "SBIN-EQ",
      symbolToken: "3045",
      ltp: 571.8,
      open: 568.75,
      high: 573.9,
      low: 567,
      close: 569.95,
      netChange: 1.85,
      percentChange: 0.32,
      tradeVolume: 1234567,
      totBuyQuan: 100,
      totSellQuan: 200,
      "52WeekHigh": 629.55,
      exchFeedTime: "14-Dec-2026 10:46:10",
      depth: { buy: [{ price: 571.75, quantity: 120, orders: 3 }], sell: [{ price: 571.8, quantity: 40, orders: 1 }] },
    });
    expect(q).toMatchObject({ exchange: "NSE", token: "3045", ltp: 571.8, prevClose: 569.95, change: 1.85, volume: 1234567, week52High: 629.55 });
    expect(q?.depth.buy[0]).toEqual({ price: 571.75, quantity: 120, orders: 3 });
    expect(normalizeQuote({ ltp: 1 })).toBeNull();
  });

  it("turns candle rows into sorted candles", () => {
    const c = normalizeCandles([
      ["2026-12-14T09:20:00+05:30", 2, 3, 1, 2.5, 10],
      ["2026-12-14T09:15:00+05:30", 1, 2, 0.5, 1.5, 5],
      ["junk"],
    ]);
    expect(c.map((x) => x.close)).toEqual([1.5, 2.5]);
  });

  it("chunks lists", () => {
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});
