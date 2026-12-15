import { describe, expect, it } from "vitest";
import { parseContractNote, parseLedger, parseTaxPnl, parseTradeSummary, type TextLine } from "@/lib/brokerImport";
import { openHoldingRows } from "@/lib/brokerImport/taxPnl";

// Lines are built the way pdfText.ts reconstructs them: cells with x positions.
let y = 800;
const L = (page: number, ...cells: [number, string][]): TextLine => ({ page, y: (y -= 10), cells: cells.map(([x, text]) => ({ x, text })) });

describe("ledger", () => {
  const lines = [
    L(1, [46, "Trading Code: X12345"]),
    L(1, [46, "Name: TEST CLIENT"]),
    L(1, [45, "Statements of Accounts Combined ABL as on Apr 01 2026 To Dec 01 2026"]),
    L(1, [47, "01/04/2026"], [139, "Opening balance"], [407, "1000.00"], [447, "1000.00"]),
    L(1, [47, "13/04/2026"], [96, "nsecm"], [139, "Trades Executed"], [332, "1500.50"], [407, "0.00"], [447, "-500.50"]),
    L(1, [47, "13/04/2026"], [96, "nsecm"], [139, "Funds debited towards BUYBACK of"], [332, "100"], [407, "0.00"], [447, "-600.50"]),
    L(1, [139, "XYZ LTD"]),
    L(1, [46, "In case of any discrepancy/error is noticed, you are requested to report"]),
    L(2, [45, "Statement of Margin Trading Facility(ABL) as on Apr 01 2026 To Dec 01 2026"]),
    L(2, [47, "01/04/2026"], [139, "Opening balance"], [407, "0.00"], [464, "0.00"]),
  ];
  const r = parseLedger(lines);
  it("reads rows, books and wrapped descriptions", () => {
    expect(r.clientCode).toBe("X12345");
    expect(r.periodFrom).toBe("2026-04-01");
    expect(r.periodTo).toBe("2026-12-01");
    expect(r.entries).toHaveLength(4);
    expect(r.entries[0]).toMatchObject({ isOpening: true, credit: 1000, balance: 1000, book: "Combined" });
    expect(r.entries[1]).toMatchObject({ exchange: "nsecm", debit: 1500.5, balance: -500.5 });
    expect(r.entries[2].description).toBe("Funds debited towards BUYBACK of XYZ LTD");
    expect(r.entries[3].book).toBe("MTF");
    expect(r.balanceBreaks).toBe(0);
  });
});

describe("trade summary", () => {
  const lines = [
    L(1, [43, "Statement of Cash segment date wise trade report summary cum bill report for the period from APR 1 2026 TO DEC 2 2026"]),
    L(1, [43, "Trading Code : X12345"]),
    L(1, [43, "[Dt: 13/04/2026 ]-EQUITY"]),
    L(1, [43, "2026068"], [135, "ABC LIMITED (Delivery)"], [270, "ABCLTD"], [377, "50"], [434, "100.00"], [526, "0"], [574, "0.00"], [649, "5.00"], [709, "5.00"], [785, "2.00"], [849, "- 5012.00"], [946, "0.00"]),
    L(1, [43, "2026068"], [135, "LONG NAME CEMENT"], [270, "LONGCEMEN"], [377, "0"], [434, "0.00"], [526, "10"], [574, "200.00"], [649, "2.00"], [709, "2.00"], [785, "1.00"], [849, "1995.00"], [946, "0.00"]),
    L(1, [135, "(Delivery)"], [270, "T"]),
    L(1, [43, "TOTAL"], [377, "50"], [526, "10"], [649, "7.00"], [709, "7.00"], [785, "3.00"], [849, "- 3017.00"], [946, "0.00"]),
    L(2, [40, "Dt: 01/06/2026-NSEFO"]),
    L(2, [38, "NIFTY BT"], [147, "Jun 30 2026"], [208, "OPTIDX"], [257, "CE 23350.00"], [362, "65"], [396, "461.0000"], [487, "0"], [523, "0.0000"], [606, "50.00"], [673, "0.00"], [741, "22.60"], [818, "0.00"], [862, "- 30037.60"], [960, "0.00"]),
    L(2, [38, "TOTAL"], [362, "65"], [487, "0"], [605, "50.00"], [672, "0.00"], [741, "22.60"], [862, "- 30037.60"], [960, "0.00"]),
  ];
  const r = parseTradeSummary(lines);
  it("reads equity and derivative rows and checks day totals", () => {
    expect(r.trades).toHaveLength(3);
    expect(r.trades[0]).toMatchObject({ tradeDate: "2026-04-13", symbol: "ABCLTD", side: "BUY", quantity: 50, price: 100, product: "DELIVERY" });
    expect(r.trades[1]).toMatchObject({ symbol: "LONGCEMENT", side: "SELL", quantity: 10 });
    expect(r.trades[2]).toMatchObject({ tradeDate: "2026-06-01", symbol: "OPTIDX NIFTY Jun 30 2026 23350.00 CE", product: "FNO", exchange: "NSE" });
    expect(r.dayTotals.every((d) => Math.abs(d.grandTotal - d.computed) < 0.01)).toBe(true);
  });
});

describe("contract note", () => {
  const lines = [
    L(1, [400, "CONTRACT NOTE CUM TAX INVOICE"]),
    L(1, [300, "Contract Note No"], [420, ": 0091739587"]),
    L(1, [300, "Trade Date"], [420, ": 05/11/2026"]),
    L(1, [20, "Client Code(UCC)"], [120, ": X12345(YA/SMIR)"]),
    L(1, [30, "BSE-CAPITAL"], [100, "-30815.79"], [160, "31.00"], [220, "31.97"], [280, "2.88"], [340, "2.88"], [400, "1.15"], [460, "0.03"], [520, "5.00"], [580, "0.00"], [640, "0.00"]),
    L(1, [30, "NSE-FUTURES"], [100, "3809.75"], [160, "2.00"], [220, "51.00"], [280, "4.59"], [340, "4.59"], [400, "1.00"], [460, "0.00"], [520, "0.00"], [580, "0.00"], [640, "0.00"]),
    L(1, [30, "Total Brokerage = 80.79"]),
    L(2, [250, "Annexure"]),
    L(2, [22, "BSE - CAPITAL - MKTROLLING (2627750 - RD - 06/11/2026 - REF. NO: 8521388)"]),
    L(2, [22, "1793849400008465229"], [100, "13:27:05"], [136, "1659600"], [170, "13:27:17"], [203, "Jyoti CNC Automation"], [280, "BUY"], [303, "30 D"], [331, "1026.1700"], [379, "1.0261"], [417, "1027.1961"], [469, "0.0000"], [510, "-30815.79"]),
    L(2, [203, "ISIN: INE980O01024"], [305, "30"]),
    L(2, [22, "NSE - FUTURES - REF. NO: 2991791"]),
    L(2, [203, "OPTIDX NIFTY Nov 17 2026"]),
    L(2, [22, "1400000057001500"], [89, "10:19:58"], [136, "4000004"], [170, "10:19:58"], [279, "SELL"], [305, "65"], [334, "59.4500"], [379, "0.7692"], [420, "58.6808"], [469, "0.0000"], [513, "3814.2500"]),
    L(2, [203, "25400.00 CE (BT)"]),
    L(2, [203, "(NET TOTAL)"], [305, "-65"]),
  ];
  const r = parseContractNote(lines);
  it("reads trades, ISINs, derivative contracts and levies", () => {
    expect(r).toMatchObject({ clientCode: "X12345", contractNoteNo: "0091739587", tradeDate: "2026-11-05", totalBrokerage: 80.79 });
    expect(r.obligations.map((o) => o.exchange)).toEqual(["BSE-CAPITAL", "NSE-FUTURES"]);
    expect(r.trades).toHaveLength(2);
    expect(r.trades[0]).toMatchObject({ isin: "INE980O01024", quantity: 30, side: "BUY", product: "DELIVERY", tradeNo: "1659600", exchange: "BSE" });
    expect(r.trades[0].otherCharges).toBeCloseTo(31 + 2.88 * 2 + 1.15 + 0.03 + 5, 2);
    expect(r.trades[1]).toMatchObject({ symbol: "OPTIDX NIFTY Nov 17 2026 25400.00 CE", side: "SELL", product: "FNO" });
    expect(r.trades[1].brokerage).toBeCloseTo(50, 1);
  });
});

describe("tax P&L", () => {
  const sheets = [
    {
      name: "Summary",
      rows: [
        ["Client Id", "X12345"],
        ["Client Name", "TEST CLIENT"],
        ["Financial Year", "2026-2027"],
        ["From Date", "01/04/2026"],
        ["To Date", "01/12/2026"],
        ["Total Taxable P&L", 120],
      ],
    },
    {
      name: "Equity+Bonds+SGB Trade Details",
      rows: [
        ["Delivery P&L", "Delivery P&L", "Delivery P&L"],
        ["ISIN", "Scrip Name", "Qty", "Buy Date", "Sell Date", "Buy Value", "Sell Value", "Charges and Statutory Levies", "STT", "Net Profit/Loss", "Long term taxable income", "Short term taxable income"],
        ["INE000000001", "ABC", 10, "01/04/2026", "01/05/2026", 1000, 1130, 5, 1, 124, "", 125],
        ["Sub total", "", "", "", "", 1000, 1130],
        ["Open Holdings as of 01/12/2026", "Open Holdings as of 01/12/2026"],
        ["ISIN", "Scrip Name", "Quantity", "Avg Buy Price", "Buy Value", "Charges and Statutory Levies", "STT"],
        ["INE000000002", "XYZ", 5, 10, 50, 1, 0],
      ],
    },
    { name: "Dividend Report", rows: [["ISIN", "Scrip Name", "Dividend Date", "Qty", "Dividend Rate", "Dividend Amount"], ["INE000000001", "ABC", "22/05/2026", 10, 2, 20]] },
  ];
  const r = parseTaxPnl(sheets);
  it("keeps realised rows only and reads dividends", () => {
    expect(r).toMatchObject({ clientCode: "X12345", financialYear: "2026-27", periodTo: "2026-12-01" });
    expect(r.realised).toHaveLength(1);
    expect(r.realised[0]).toMatchObject({ category: "DELIVERY", symbol: "ABC", netPnl: 124, shortTerm: 125, sellDate: "2026-05-01" });
    expect(r.dividends).toEqual([{ isin: "INE000000001", symbol: "ABC", date: "2026-05-22", quantity: 10, rate: 2, amount: 20 }]);
    expect(r.summary["Total Taxable P&L"]).toBe(120);
  });
});

describe("tax P&L open holdings under an empty Open Sell section", () => {
  // Angel's real layout: the empty "Open Sell" header sits straight above the
  // "Open Holdings as of" title with no blank row between them.
  const sheet = {
    name: "Equity+Bonds+SGB Trade Details",
    rows: [
      ["Open Sell", "Open Sell"],
      ["ISIN", "Scrip Name", "Quantity", "Sell Date", "Avg Sell Price", "Sell Value", "Charges and Statutory Levies", "STT"],
      ["Open Holdings as of 15/12/2026", "Open Holdings as of 15/12/2026"],
      ["ISIN", "Scrip Name", "Quantity", "Avg Buy Price", "Buy Value", "Charges and Statutory Levies", "STT", "Closing rate", "Turnover", "Short term Unrealised P&L", "Long term Unrealised P&L"],
      ["INE364U01010", "ADANIGREEN", 150, 1166.64, 174582.5, 0, 0, 1145.6, 0, -3463.44, 307.57],
      ["Sub total", "", "", "", 174582.5],
      ["Qty Breakup", "Qty Breakup"],
      ["ISIN", "Scrip Name", "Total Qty", "DP Qty", "Pool Qty", "CUSPA Qty", "MTF Qty", "Pledge Qty", "Long term quantity", "Short term quantity"],
      ["INE364U01010", "ADANIGREEN", 150, 150, 0, 0, 0, 0, 90, 60],
    ],
  };
  it("reads the holdings, closing rate and long/short-term split", () => {
    expect(openHoldingRows(sheet)).toEqual([
      {
        asOf: "2026-12-15",
        isin: "INE364U01010",
        symbol: "ADANIGREEN",
        quantity: 150,
        avgBuyPrice: 1166.64,
        buyValue: 174582.5,
        closingRate: 1145.6,
        stUnrealised: -3463.44,
        ltUnrealised: 307.57,
        ltQty: 90,
        stQty: 60,
      },
    ]);
  });
});

describe("contract note obligation with the net amount column", () => {
  // Angel's current layout: CGST and SGST (no IGST column) and the net amount last.
  const r = parseContractNote([
    L(1, [400, "CONTRACT NOTE CUM TAX INVOICE"]),
    L(1, [300, "Contract Note No"], [420, ": 0091739588"]),
    L(1, [300, "Trade Date"], [420, ": 14/12/2026"]),
    L(1, [20, "Client Code(UCC)"], [120, ": X12345(YA/SMIR)"]),
    L(1, [27, "NSE-CAPITAL"], [76, "47422.53"], [126, "47.00"], [171, "48.98"], [217, "4.41"], [262, "4.41"], [307, "1.46"], [352, "0.05"], [390, "0.00"], [427, "0.00"], [472, "0.00"], [526, "47365.21"]),
  ]);
  it("maps exchange, SEBI and stamp to their own columns", () => {
    expect(r.obligations[0]).toMatchObject({ stt: 47, cgst: 4.41, sgst: 4.41, igst: 0, exchangeCharges: 1.46, sebiFees: 0.05, stampDuty: 0, ipfCharges: 0, otherCharges: 0 });
  });
});
