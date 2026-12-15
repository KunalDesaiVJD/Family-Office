import { describe, expect, it } from "vitest";
import { findExisting, planVouchers, voucherXml, type AccountConfig } from "../../apps/api/src/tally/angelTallySync";
import type { ParsedLedger, ParsedTrade, ParsedTradeSummary } from "../../src/lib/brokerImport";

const acct: AccountConfig = {
  clientCode: "X10001",
  company: "Test Company",
  brokerLedger: "Broker Ledger",
  investmentLedger: "Share Investments",
  chargesLedger: "Demat Charges",
  bankLedger: "Test Bank",
  stockGroup: "Primary",
  unit: "nos",
  sourceDirs: [],
  stockItems: { "500001": "Alpha Ltd", ALPHA: "Alpha Ltd" },
};

const trade = (p: Partial<ParsedTrade>): ParsedTrade => ({
  tradeDate: "2026-12-01", exchange: "NSE", segment: "CAPITAL", symbol: "ALPHA", scripName: "ALPHA LTD", side: "BUY",
  quantity: 10, price: 100, brokerage: 1, otherCharges: 1.5, product: "DELIVERY", ...p,
});

const summary: ParsedTradeSummary = {
  kind: "TRADE_SUMMARY", clientCode: "X10001", clientName: "TEST", periodFrom: "2026-04-01", periodTo: "2026-12-02",
  trades: [
    trade({}),
    trade({ exchange: "BSE", symbol: "500001", quantity: 5, price: 100, brokerage: 0.5, otherCharges: 0.6 }),
    trade({ symbol: "BETA", scripName: "BETA LTD", side: "SELL", quantity: 20, price: 50, brokerage: 1, otherCharges: 1.2 }),
    trade({ tradeDate: "2026-11-30", symbol: "BETA", side: "SELL", quantity: 1, price: 10, brokerage: 0, otherCharges: 0 }),
  ],
  dayTotals: [],
};

const ledger: ParsedLedger = {
  kind: "LEDGER", clientCode: "X10001", clientName: "TEST", periodFrom: "2026-04-01", periodTo: "2026-12-02", balanceBreaks: 0,
  entries: [
    { book: "Combined", date: "2026-12-01", exchange: "nsecm", description: "Trades Executed", debit: 0, credit: 1, balance: 1, isOpening: false },
    { book: "Combined", date: "2026-12-02", exchange: "nsecm", description: "DP Charges", debit: 23.6, credit: 0, balance: 1, isOpening: false },
    { book: "Combined", date: "2026-12-02", exchange: "nsecm", description: "Funds Added", debit: 0, credit: 5000, balance: 1, isOpening: false },
  ],
};

describe("Angel to Tally sync planning", () => {
  const { vouchers, newItems } = planVouchers(acct, { summaries: [summary], contractNotes: [], ledgers: [ledger] }, "2026-12-01", ["Alpha Ltd"]);

  it("makes one journal per trade day, one line per stock item and side, rounded to the rupee", () => {
    const day = vouchers.find((v) => v.kind === "TRADES")!;
    expect(vouchers.filter((v) => v.kind === "TRADES")).toHaveLength(1);
    expect(day.stock).toEqual([
      { item: "Alpha Ltd", symbol: "Alpha Ltd", side: "BUY", quantity: 15, amount: 1504 },
      { item: "BETA", symbol: "BETA", side: "SELL", quantity: 20, amount: 998 },
    ]);
    expect(day.brokerAmount).toBe(998 - 1504);
    expect(newItems).toEqual(["BETA"]);
  });

  it("takes DP charges and funds from the ledger, not trades", () => {
    expect(vouchers.filter((v) => v.kind === "CHARGES").map((v) => v.brokerAmount)).toEqual([-24]);
    expect(vouchers.filter((v) => v.kind === "FUNDS_IN").map((v) => [v.voucherType, v.brokerAmount])).toEqual([["Payment", 5000]]);
  });

  it("debits buys and credits sells in the voucher XML", () => {
    const xml = voucherXml(vouchers.find((v) => v.kind === "TRADES")!, acct);
    expect(xml).toContain("<LEDGERNAME>Share Investments</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-1504.00</AMOUNT>");
    expect(xml).toContain("<RATE>100.27/nos</RATE>");
    expect(xml).toContain("<LEDGERNAME>Broker Ledger</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>506.00</AMOUNT>");
    expect(xml).toContain("[FWOS X10001:2026-12-01:TRADES]");
  });

  it("skips a day Tally already has", () => {
    const day = vouchers.find((v) => v.kind === "TRADES")!;
    const tally = [{ date: "2026-12-01", type: "Journal", number: "9", narration: "", guid: "g", lines: [{ ledger: "Share Investments", amount: -1 }] }];
    expect(findExisting(day, acct, tally)?.number).toBe("9");
    expect(findExisting(day, acct, [{ ...tally[0], date: "2026-12-02" }])).toBeUndefined();
  });
});
