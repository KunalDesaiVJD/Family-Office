import { describe, expect, it } from "vitest";

import { planLedgerFunds, type ExistingTransfer } from "@/lib/funds/ledgerFunds";

const lines = [
  { date: "2026-04-01", description: "Opening Balance", debit: 0, credit: 5000, isOpening: true },
  { date: "2026-05-02", description: "Funds received NEFT HDFC0001", debit: 0, credit: 100000 },
  { date: "2026-06-10", description: "Bill for NSE settlement 2026111", debit: 25000, credit: 0 },
  { date: "2026-07-04", description: "Funds Payout to bank", debit: 20000, credit: 0 },
  { date: "2026-10-03", description: "Running Account Settlement payout", debit: 55000, credit: 0 },
];

describe("planLedgerFunds", () => {
  it("adds unreported pay-ins, payouts and the quarterly settlement, skipping trades", () => {
    const plan = planLedgerFunds(lines, []);
    expect(plan.confirm).toEqual([]);
    expect(plan.create.map((c) => [c.direction, c.amount, c.mode])).toEqual([
      ["PAY_IN", 100000, "NEFT"],
      ["PAY_OUT", 20000, "Payout"],
      ["PAY_OUT", 55000, "Quarterly settlement"],
    ]);
  });

  it("confirms a reported deposit within three days instead of adding it", () => {
    const reported: ExistingTransfer = { id: "t1", direction: "PAY_IN", amount: 100000, transferDate: "2026-05-01", reference: "UTR1", note: null };
    const plan = planLedgerFunds(lines, [reported]);
    expect(plan.confirm).toEqual([{ id: "t1", note: expect.stringContaining("angel-ledger:2026-05-02:PAY_IN:100000.00:1") }]);
    expect(plan.create).toHaveLength(2);
  });

  it("adds nothing when the same ledger is imported again", () => {
    const first = planLedgerFunds(lines, []);
    const existing: ExistingTransfer[] = first.create.map((c, i) => ({ id: `n${i}`, direction: c.direction, amount: c.amount, transferDate: c.transferDate, reference: c.reference, note: c.note }));
    expect(planLedgerFunds(lines, existing)).toEqual({ confirm: [], create: [] });
  });
});
