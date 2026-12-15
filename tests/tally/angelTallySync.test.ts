import { describe, expect, it } from "vitest";
import {
  findExisting,
  planVouchers,
  tradeDays,
  voucherXml,
  type AngelTrade,
  type CompanyLink,
} from "../../apps/api/src/tally/angelTallySync";
import { matchAll } from "../../apps/api/src/tally/matcher";
import type { TallyVoucher } from "../../apps/api/src/tally/tallyClient";

const link: CompanyLink = {
  clientCode: "X10001",
  brokerLedger: "Broker Ledger",
  investmentLedger: "Share Investments",
  chargesLedger: "Demat Charges",
  bankLedger: "Test Bank",
  unit: "nos",
  itemMap: { "500001": "Alpha Ltd", ALPHA: "Alpha Ltd" },
};

const trade = (p: Partial<AngelTrade>): AngelTrade => ({
  tradeDate: "2026-12-01", source: "TRADE_SUMMARY", exchange: "NSE", segment: "CAPITAL", product: "DELIVERY", symbol: "ALPHA", scripName: "ALPHA LTD",
  isin: null, side: "BUY", quantity: 10, price: 100, netRate: null, brokerage: 1, otherCharges: 1.5, ...p,
});

const trades = [
  trade({}),
  trade({ exchange: "BSE", symbol: "500001", quantity: 5, price: 100, brokerage: 0.5, otherCharges: 0.6 }),
  trade({ symbol: "BETA", scripName: "BETA LTD", side: "SELL", quantity: 20, price: 50, brokerage: 1, otherCharges: 1.2 }),
  trade({ tradeDate: "2026-11-30", symbol: "BETA", side: "SELL", quantity: 1, price: 10, brokerage: 0, otherCharges: 0 }),
];

const ledger = [
  { date: "2026-12-01", description: "Trades Executed", debit: 0, credit: 1, balance: 1 },
  { date: "2026-12-02", description: "DP Charges", debit: 23.6, credit: 0, balance: 1 },
  { date: "2026-12-02", description: "Funds Added", debit: 0, credit: 5000, balance: 1 },
];

const days = tradeDays(trades, [], "2026-12-05");
const plan = (over: Partial<Parameters<typeof planVouchers>[0]> = {}) =>
  planVouchers({ link, postFrom: "2026-12-01", days, ledger, corporateActions: [], stockBefore: () => undefined, existingItems: ["Alpha Ltd"], ...over });

const tv = (p: Partial<TallyVoucher>): TallyVoucher => ({ date: "2026-12-01", type: "Journal", number: "9", narration: "", guid: "g", lines: [], ...p });

describe("Angel to Tally voucher planning", () => {
  const { vouchers, newItems } = plan();

  it("makes one journal per trade day, one line per stock item and side, rounded to the rupee", () => {
    const day = vouchers.find((v) => v.kind === "TRADES")!;
    expect(vouchers.filter((v) => v.kind === "TRADES")).toHaveLength(1);
    expect(day.lines).toEqual([
      { item: "Alpha Ltd", side: "BUY", quantity: 15, amount: 1504 },
      { item: "BETA", side: "SELL", quantity: 20, amount: 998 },
    ]);
    expect(day.amount).toBe(998 - 1504);
    expect(newItems).toEqual(["BETA"]);
  });

  it("takes DP charges and funds from the ledger, not trades", () => {
    expect(vouchers.filter((v) => v.kind === "CHARGES").map((v) => v.amount)).toEqual([-24]);
    expect(vouchers.filter((v) => v.kind === "FUNDS_IN").map((v) => [v.voucherType, v.amount])).toEqual([["Payment", 5000]]);
  });

  it("debits buys and credits sells in the voucher XML", () => {
    const xml = voucherXml(vouchers.find((v) => v.kind === "TRADES")!, link);
    expect(xml).toContain("<LEDGERNAME>Share Investments</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1504.00</AMOUNT>");
    expect(xml).toContain("<RATE>100.27/nos</RATE>");
    expect(xml).toContain("<LEDGERNAME>Broker Ledger</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>506.00</AMOUNT>");
    expect(xml).toContain("[FWOS X10001:2026-12-01:TRADES]");
  });

  it("skips a day Tally already has", () => {
    const day = vouchers.find((v) => v.kind === "TRADES")!;
    const t = tv({ lines: [{ ledger: "Share Investments", amount: -1 }] });
    expect(findExisting(day, link, [t])?.number).toBe("9");
    expect(findExisting(day, link, [{ ...t, date: "2026-12-02" }])).toBeUndefined();
  });

  it("uses live fills only for finished delivery days, with charges estimated", () => {
    const live = [trade({ tradeDate: "2026-12-10", source: "SMARTAPI", brokerage: 0, otherCharges: 0 })];
    expect(tradeDays(live, [], "2026-12-10")).toHaveLength(0);
    const [d] = tradeDays(live, [], "2026-12-11");
    expect(d.source).toBe("SMARTAPI");
    expect(d.net).toBeLessThan(-1000);
    expect(d.net).toBeGreaterThan(-1004);
  });

  it("spreads contract note levies so the day ties to Angel", () => {
    const cn = [
      trade({ source: "CONTRACT_NOTE", netRate: 100.1, brokerage: 0, otherCharges: 0 }),
      trade({ source: "CONTRACT_NOTE", symbol: "BETA", side: "SELL", quantity: 20, price: 50, netRate: 49.95, brokerage: 0, otherCharges: 0 }),
    ];
    const [d] = tradeDays(cn, [{ tradeDate: "2026-12-01", payInPayOut: 0, levies: 3.5 }], "2026-12-05");
    expect(d.net).toBeCloseTo(-1001 + 999 - 3.5, 2);
  });

  it("books a bonus as nil-cost shares and a split at the same cost", () => {
    const stock = () => ({ quantity: 100, value: 5000 });
    const ca = { id: "c1", symbol: "ALPHA", isin: null, ratioFrom: 1, ratioTo: 1, exDate: "2026-12-03" };
    const bonus = plan({ ledger: [], days: [], corporateActions: [{ ...ca, kind: "BONUS" }], stockBefore: stock }).vouchers[0];
    expect(bonus.voucherType).toBe("Stock Journal");
    expect(bonus.lines).toEqual([{ item: "Alpha Ltd", side: "IN", quantity: 100, amount: 0 }]);
    const split = plan({ ledger: [], days: [], corporateActions: [{ ...ca, kind: "SPLIT", ratioTo: 5 }], stockBefore: stock }).vouchers[0];
    expect(split.lines).toEqual([
      { item: "Alpha Ltd", side: "OUT", quantity: 100, amount: 5000 },
      { item: "Alpha Ltd", side: "IN", quantity: 500, amount: 5000 },
    ]);
    expect(voucherXml(split, link)).toContain("INVENTORYENTRIESIN.LIST");
  });
});

describe("Angel against Tally matching", () => {
  const base = {
    link,
    from: "2026-04-01",
    days,
    ledger,
    angelDataTo: "2026-12-02",
    holdings: [],
    holdingsAsOf: null,
    tallyStock: [],
    existingItems: ["Alpha Ltd"],
    corporateActions: [],
    pendingKeys: new Set<string>(),
    balance: null,
  };
  const dayVch = tv({ lines: [{ ledger: "Share Investments", amount: 506 }, { ledger: "Broker Ledger", amount: 506 }] });

  it("matches a trade day within rounding and flags a missing one", () => {
    const checks = matchAll({ ...base, tally: [dayVch] });
    const d1 = checks.find((c) => c.key === "X10001:2026-12-01:TRADES")!;
    expect(d1.status).toBe("MATCHED");
    expect(checks.find((c) => c.key === "X10001:2026-11-30:TRADES")!.status).toBe("DIFFERENCE");
  });

  it("marks Tally entries after Angel's data as waiting", () => {
    const later = tv({ date: "2026-12-09", type: "Journal", number: "12", lines: [{ ledger: "Demat Charges", amount: -20 }, { ledger: "Broker Ledger", amount: 20 }] });
    const c = matchAll({ ...base, tally: [dayVch, later] }).find((x) => x.label.startsWith("Journal 12"))!;
    expect(c.status).toBe("WAITING");
  });

  it("matches charges and funds booked within a week", () => {
    const funds = tv({ date: "2026-12-04", type: "Payment", number: "3", lines: [{ ledger: "Broker Ledger", amount: -5000 }, { ledger: "Test Bank", amount: 5000 }] });
    const c = matchAll({ ...base, tally: [funds] }).find((x) => x.area === "FUNDS")!;
    expect(c.status).toBe("MATCHED");
    expect(c.reason).toContain("different date");
  });

  it("explains a holding gap as an unbooked bonus", () => {
    const checks = matchAll({
      ...base,
      tally: [],
      holdings: [{ symbol: "ALPHA-EQ", isin: null, quantity: 200 }],
      holdingsAsOf: "2026-12-10",
      tallyStock: [{ name: "Alpha Ltd", quantity: 100 }],
    });
    const h = checks.find((c) => c.area === "HOLDING")!;
    expect(h.status).toBe("DIFFERENCE");
    expect(h.reason).toContain("1:1 bonus");
  });

  it("waits on a trade the statement day has not billed, and explains the balance with it", () => {
    const cgcl = tv({ date: "2026-12-02", number: "131", lines: [{ ledger: "Share Investments", amount: -43302 }, { ledger: "Broker Ledger", amount: 43302 }] });
    const checks = matchAll({ ...base, tally: [dayVch, cgcl], balance: { date: "2026-12-02", angel: 47401.22, tally: 47401.22 - 43302 } });
    expect(checks.find((c) => c.key === "X10001:2026-12-02:TRADES")!.status).toBe("WAITING");
    const bal = checks.find((c) => c.area === "BALANCE")!;
    expect(bal.status).toBe("WAITING");
  });
});