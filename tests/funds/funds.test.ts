import { describe, expect, it } from "vitest";

import { checkFunds, netReportedTransfers } from "@/lib/funds/fundsCheck";
import { classifyOrderOutcome } from "@/lib/funds/orderOutcome";
import type { FundTransfer } from "@/types/funds";

const codes = (r: ReturnType<typeof checkFunds>) => r.messages.map((m) => m.code);

describe("checkFunds", () => {
  it("allows when Angel and the register agree and funds suffice", () => {
    const r = checkFunds({ required: 50_000, recordedAvailable: 200_000, brokerAvailable: 200_000 });
    expect(r.allowed).toBe(true);
    expect(codes(r)).toEqual(["ok"]);
  });

  it("blocks with the add-funds message when Angel lacks funds (unreported withdrawal)", () => {
    const r = checkFunds({ required: 150_000, recordedAvailable: 200_000, brokerAvailable: 100_000 });
    expect(r.allowed).toBe(false);
    expect(codes(r)).toEqual(["broker_insufficient", "unreported_withdrawal"]);
    expect(r.messages[0].text).toMatch(/Please add funds to Angel/);
    expect(r.messages[0].text).toMatch(/Funds Register with the date/);
  });

  it("allows but asks to report an unreported deposit", () => {
    const r = checkFunds({ required: 150_000, recordedAvailable: 100_000, brokerAvailable: 300_000 });
    expect(r.allowed).toBe(true);
    expect(codes(r)).toEqual(["unreported_deposit"]);
  });

  it("ignores differences within the tolerance", () => {
    const r = checkFunds({ required: 0, recordedAvailable: 100_000, brokerAvailable: 100_500 });
    expect(codes(r)).toEqual(["ok"]);
  });

  it("falls back to the register when Angel cannot be reached", () => {
    expect(checkFunds({ required: 10, recordedAvailable: 100, brokerAvailable: null })).toMatchObject({ allowed: true });
    const blocked = checkFunds({ required: 1_000, recordedAvailable: 100, brokerAvailable: null });
    expect(blocked.allowed).toBe(false);
    expect(codes(blocked)).toEqual(["recorded_insufficient"]);
  });
});

describe("netReportedTransfers", () => {
  it("adds pay-ins and subtracts pay-outs for one account", () => {
    const t = (id: string, account: string, direction: FundTransfer["direction"], amount: number): FundTransfer => ({
      id, tenantId: "t", brokerAccountId: account, direction, amount, transferDate: "2026-12-01", mode: "NEFT",
      reference: null, reportedBy: "u", reportedAt: "2026-12-01T10:00:00+05:30", status: "reported", note: null,
    });
    const rows = [t("1", "a", "pay_in", 500), t("2", "a", "pay_out", 200), t("3", "b", "pay_in", 999)];
    expect(netReportedTransfers(rows, "a")).toBe(300);
  });
});

describe("classifyOrderOutcome", () => {
  it("explains a funds rejection", () => {
    const o = classifyOrderOutcome({ status: "rejected", brokerText: "RMS:Margin Exceeds,Required:12000, Available:500" });
    expect(o).toMatchObject({ state: "rejected", reason: "insufficient_funds" });
    expect(o.message).toMatch(/insufficient funds/i);
  });

  it("does not confuse missing shares with missing funds", () => {
    expect(classifyOrderOutcome({ status: "rejected", brokerText: "Insufficient quantity in holdings" }).reason).toBe(
      "insufficient_holdings",
    );
  });

  it("recognises price band, quantity and other rejections", () => {
    expect(classifyOrderOutcome({ status: "rejected", brokerText: "Price is out of circuit limits" }).reason).toBe("price_band");
    expect(classifyOrderOutcome({ status: "rejected", brokerText: "Quantity should be multiple of lot size" }).reason).toBe("quantity");
    expect(classifyOrderOutcome({ status: "rejected", brokerText: "Something new" })).toMatchObject({ reason: "other" });
  });

  it("tracks executed, partial, open and cancelled orders", () => {
    expect(classifyOrderOutcome({ status: "complete" }).state).toBe("executed");
    expect(classifyOrderOutcome({ status: "open", filledQty: 4, quantity: 10 }).state).toBe("partially_filled");
    expect(classifyOrderOutcome({ status: "trigger pending" }).state).toBe("open");
    expect(classifyOrderOutcome({ status: "cancelled" }).state).toBe("cancelled");
  });
});
