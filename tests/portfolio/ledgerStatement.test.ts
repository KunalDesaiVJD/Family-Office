import { describe, expect, it } from "vitest";

import { buildStatement, classifyLedgerEntry, drCr, financialYear, monthOf, type LedgerRowInput } from "@/lib/ledger/statement";

const row = (id: string, date: string, sequence: number, description: string, debit: number, credit: number, balance: number, isOpening = false): LedgerRowInput => ({
  id, date, sequence, exchange: "", description, debit, credit, balance, isOpening,
});

const rows: LedgerRowInput[] = [
  row("o", "2026-04-01", 0, "Opening balance", 0, 1000, 1000, true),
  row("a", "2026-04-13", 1, "Trades Executed", 1500.5, 0, -500.5),
  row("b", "2026-05-02", 2, "Funds received NEFT HDFC0000123", 0, 2000, 1499.5),
  row("c", "2026-05-31", 3, "DP charges for the month", 23.6, 0, 1475.9),
  row("d", "2026-06-10", 4, "Dividend ITC", 0, 120, 1595.9),
];

describe("account statement", () => {
  it("starts from Angel's opening balance and ends at the last balance", () => {
    const s = buildStatement(rows, { from: "2026-04-01", to: "2027-03-31" });
    expect(s.opening).toBe(1000);
    expect(s.closing).toBe(1595.9);
    expect(s.totalDebit).toBe(1524.1);
    expect(s.totalCredit).toBe(2120);
    expect(s.rows.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(s.breaks).toBe(0);
  });

  it("takes the opening of a later period from the last earlier entry", () => {
    const s = buildStatement(rows, { from: "2026-05-01", to: "2026-05-31" });
    expect(s.opening).toBe(-500.5);
    expect(s.closing).toBe(1475.9);
    expect(s.rows).toHaveLength(2);
  });

  it("filters by type and search without changing the period totals", () => {
    const s = buildStatement(rows, { from: "2026-04-01", to: "2027-03-31" }, { type: "CHARGES" });
    expect(s.rows.map((r) => r.id)).toEqual(["c"]);
    expect(s.periodCount).toBe(4);
    expect(s.totalCredit).toBe(2120);
    expect(buildStatement(rows, { from: "2026-04-01", to: "2027-03-31" }, { query: "neft" }).rows[0].id).toBe("b");
  });

  it("counts balances that do not follow from the row above", () => {
    const broken = [...rows, row("e", "2026-07-01", 5, "Trades Executed", 100, 0, 900)];
    expect(buildStatement(broken, { from: "2026-04-01", to: "2027-03-31" }).breaks).toBe(1);
  });

  it("recognises Angel's entry types", () => {
    expect(classifyLedgerEntry("Trades Executed", 10, 0)).toBe("TRADES");
    expect(classifyLedgerEntry("Funds debited towards BUYBACK of XYZ LTD", 100, 0)).toBe("CORPORATE");
    expect(classifyLedgerEntry("Funds added through UPI", 0, 500)).toBe("FUNDS_IN");
    expect(classifyLedgerEntry("Payout to bank IMPS 704", 500, 0)).toBe("PAYOUT");
    expect(classifyLedgerEntry("Interest on delayed payment", 12, 0)).toBe("CHARGES");
  });

  it("formats balances as Dr and Cr and finds periods", () => {
    expect(drCr(1234567.8)).toBe("12,34,567.80 Cr");
    expect(drCr(-500.5)).toBe("500.50 Dr");
    expect(financialYear("2026-12-15")).toEqual({ from: "2026-04-01", to: "2027-03-31", label: "FY 2026-27" });
    expect(financialYear("2027-02-01").from).toBe("2026-04-01");
    expect(monthOf("2026-02-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
});
