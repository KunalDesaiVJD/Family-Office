import { describe, expect, it } from "vitest";

import {
  buildChain,
  parseAngelExpiry,
  parseGreeks,
  parseQuotes,
  strikesAround,
  summariseChain,
  upcomingExpiries,
  type ChainContract,
} from "@/lib/trading/optionChain";

const contract = (strike: number, type: "CE" | "PE", token: string): ChainContract => ({
  exchange: "NFO",
  token,
  symbol: `NIFTY26DEC26${strike}${type}`,
  strike,
  type,
  lotSize: 75,
  tickSize: 0.05,
});

describe("option chain", () => {
  it("parses Angel expiries and keeps upcoming ones, nearest first", () => {
    expect(parseAngelExpiry("26DEC2026")).toBe(Date.UTC(2026, 11, 26));
    expect(Number.isNaN(parseAngelExpiry("2026-12-26"))).toBe(true);
    const now = Date.UTC(2026, 11, 14, 10);
    expect(upcomingExpiries(["30JAN2027", "26DEC2026", "28NOV2026", "26DEC2026"], now)).toEqual(["26DEC2026", "30JAN2027"]);
  });

  it("picks strikes around the spot", () => {
    const strikes = [24000, 24100, 24200, 24300, 24400, 24500, 24600];
    expect(strikesAround(strikes, 24320, 2)).toEqual([24100, 24200, 24300, 24400, 24500]);
    expect(strikesAround(strikes, 23000, 1)).toEqual([24000, 24100]);
    expect(strikesAround(strikes, 0, 1)).toEqual([24200, 24300, 24400]);
  });

  it("joins quotes and Greeks per strike and summarises", () => {
    const contracts = [contract(100, "CE", "1"), contract(100, "PE", "2"), contract(110, "CE", "3"), contract(110, "PE", "4")];
    const quotes = parseQuotes([
      { symbolToken: "1", ltp: "12", opnInterest: "100", depth: { buy: [{ price: 11.9 }], sell: [{ price: 12.1 }] } },
      { symbolToken: "2", ltp: "2", opnInterest: "300" },
      { symbolToken: "3", ltp: "5", opnInterest: "400" },
      { symbolToken: "4", ltp: "8", opnInterest: "50" },
    ]);
    const greeks = parseGreeks([{ strikePrice: "100.000000", optionType: "CE", delta: "0.6", gamma: "0.01", theta: "-2", vega: "3", impliedVolatility: "14.5" }]);
    const rows = buildChain(contracts, quotes, greeks);
    expect(rows.map((r) => r.strike)).toEqual([100, 110]);
    expect(rows[0].call?.delta).toBe(0.6);
    expect(rows[0].call?.bid).toBe(11.9);
    expect(rows[0].put?.delta).toBeNull();
    const s = summariseChain(rows, 104);
    expect(s.atmStrike).toBe(100);
    expect(s.totalCallOi).toBe(500);
    expect(s.totalPutOi).toBe(350);
    expect(s.pcr).toBeCloseTo(0.7);
    // Settling at 100: calls pay 0, puts pay 10*50 = 500. At 110: calls pay 10*100 = 1000.
    expect(s.maxPain).toBe(100);
  });
});
