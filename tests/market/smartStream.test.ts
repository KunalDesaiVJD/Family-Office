import { describe, expect, it } from "vitest";

import { applyTick, batchTicks, parseStreamPacket, subscribeRequest, toLiveTick } from "@/lib/market/smartStream";
import { marketClosedReason, priceBandProblem } from "@/lib/trading/angelRules";

/** Build a Snap Quote packet the way Angel sends it. */
function snapPacket(o: { exchangeType: number; token: string; ltp: number; close: number; bids: number[]; asks: number[] }): Uint8Array {
  const buf = new ArrayBuffer(379);
  const v = new DataView(buf);
  const bytes = new Uint8Array(buf);
  v.setUint8(0, 3);
  v.setUint8(1, o.exchangeType);
  for (let i = 0; i < o.token.length; i++) bytes[2 + i] = o.token.charCodeAt(i);
  v.setBigInt64(27, 1n, true);
  v.setBigInt64(35, 1_765_700_000_000n, true);
  v.setBigInt64(43, BigInt(o.ltp), true);
  v.setBigInt64(51, 10n, true);
  v.setBigInt64(59, BigInt(o.ltp), true);
  v.setBigInt64(67, 123456n, true);
  v.setFloat64(75, 5000, true);
  v.setFloat64(83, 7000, true);
  v.setBigInt64(91, BigInt(o.close), true);
  v.setBigInt64(99, BigInt(o.ltp + 500), true);
  v.setBigInt64(107, BigInt(o.close - 500), true);
  v.setBigInt64(115, BigInt(o.close), true);
  // Angel's flag: sellers first here, with flag 0, to prove the side is read from prices.
  let at = 147;
  for (const p of o.asks) {
    v.setUint16(at, 0, true);
    v.setBigInt64(at + 2, 100n, true);
    v.setBigInt64(at + 10, BigInt(p), true);
    v.setUint16(at + 18, 3, true);
    at += 20;
  }
  for (const p of o.bids) {
    v.setUint16(at, 1, true);
    v.setBigInt64(at + 2, 200n, true);
    v.setBigInt64(at + 10, BigInt(p), true);
    v.setUint16(at + 18, 4, true);
    at += 20;
  }
  v.setBigInt64(347, BigInt(o.close * 1.2), true);
  v.setBigInt64(355, BigInt(o.close * 0.8), true);
  return bytes;
}

describe("SmartStream packets", () => {
  const packet = snapPacket({
    exchangeType: 1,
    token: "2885",
    ltp: 250_050,
    close: 248_000,
    bids: [250_000, 249_995, 249_990, 249_985, 249_980],
    asks: [250_060, 250_065, 250_070, 250_075, 250_080],
  });

  it("parses price, totals and circuits in rupees", () => {
    const t = parseStreamPacket(packet)!;
    expect(t.exchange).toBe("NSE");
    expect(t.token).toBe("2885");
    expect(t.ltp).toBe(2500.5);
    expect(t.prevClose).toBe(2480);
    expect(t.volume).toBe(123456);
    expect(t.totBuyQty).toBe(5000);
    expect(t.upperCircuit).toBe(2976);
    expect(t.lowerCircuit).toBe(1984);
  });

  it("puts the lower prices on the bid side, best first", () => {
    const t = parseStreamPacket(packet)!;
    expect(t.depth!.buy.map((l) => l.price)).toEqual([2500, 2499.95, 2499.9, 2499.85, 2499.8]);
    expect(t.depth!.sell[0]).toEqual({ price: 2500.6, quantity: 100, orders: 3 });
  });

  it("ignores short or unknown packets", () => {
    expect(parseStreamPacket(new Uint8Array(10))).toBeNull();
    const bad = packet.slice();
    bad[1] = 99;
    expect(parseStreamPacket(bad)).toBeNull();
  });

  it("subscribes by exchange type in Snap Quote mode", () => {
    const req = subscribeRequest(1, [
      { exchange: "NSE", token: "1" },
      { exchange: "NFO", token: "2" },
      { exchange: "NSE", token: "3" },
    ]);
    expect(req.params.mode).toBe(3);
    expect(req.params.tokenList).toEqual([
      { exchangeType: 1, tokens: ["1", "3"] },
      { exchangeType: 2, tokens: ["2"] },
    ]);
  });

  it("carries ticks to the screen and applies them", () => {
    const live = toLiveTick(parseStreamPacket(packet)!);
    const q = applyTick(
      {
        ltp: 2400,
        change: 0,
        changePct: 0,
        open: 0,
        high: 0,
        low: 0,
        prevClose: 2480,
        volume: 0,
        avgPrice: 0,
        lastQty: 0,
        totBuyQty: 0,
        totSellQty: 0,
        upperCircuit: 0,
        lowerCircuit: 0,
        depth: { buy: [], sell: [] },
        feedTime: null,
        updatedAt: null,
      },
      live,
    );
    expect(q.ltp).toBe(2500.5);
    expect(q.change).toBeCloseTo(20.5);
    expect(q.depth.buy).toHaveLength(5);
  });

  it("keeps each notification under the size limit", () => {
    const live = toLiveTick(parseStreamPacket(packet)!);
    const batches = batchTicks(Array.from({ length: 100 }, (_, i) => ({ ...live, k: `NSE:${i}` })));
    expect(batches.length).toBeGreaterThan(1);
    for (const b of batches) expect(JSON.stringify(b).length).toBeLessThan(7200);
    expect(batches.flat()).toHaveLength(100);
  });
});

describe("order pre-checks", () => {
  // 2026-12-14 is a Monday.
  const ist = (hhmm: string, date = "2026-12-14") => Date.parse(`${date}T${hhmm}:00+05:30`);

  it("knows when each exchange is open", () => {
    expect(marketClosedReason("NSE", ist("10:00"))).toBeNull();
    expect(marketClosedReason("NSE", ist("15:45"))).toMatch(/closed now/);
    expect(marketClosedReason("MCX", ist("21:00"))).toBeNull();
    expect(marketClosedReason("NSE", ist("10:00", "2026-12-13"))).toMatch(/weekends/);
  });

  it("stops prices outside the circuit limits", () => {
    expect(priceBandProblem(110, 90, 105)).toMatch(/above/);
    expect(priceBandProblem(85, 90, 105)).toMatch(/below/);
    expect(priceBandProblem(100, 90, 105)).toBeNull();
    expect(priceBandProblem(100, 0, 0)).toBeNull();
  });
});
