import type { FundTransfer } from "@/types/funds";
import { TENANT_ID } from "./tenant";

// Illustrative funds register entries. Real entries are reported by users with
// the date the money moved, and checked against Angel's live funds.
export const fundTransfers: FundTransfer[] = [
  {
    id: "fnd_001",
    tenantId: TENANT_ID,
    brokerAccountId: "brk_ang_kunal",
    direction: "pay_in",
    amount: 2_500_000,
    transferDate: "2026-12-01",
    mode: "NEFT",
    reference: "UTR ending 4471",
    reportedBy: "Kunal Desai",
    reportedAt: "2026-12-01T10:12:00+05:30",
    status: "confirmed",
    note: null,
  },
  {
    id: "fnd_002",
    tenantId: TENANT_ID,
    brokerAccountId: "brk_ang_vijay",
    direction: "pay_out",
    amount: 1_000_000,
    transferDate: "2026-12-05",
    mode: "Payout request",
    reference: null,
    reportedBy: "Vijay Desai",
    reportedAt: "2026-12-05T15:40:00+05:30",
    status: "confirmed",
    note: null,
  },
  {
    id: "fnd_003",
    tenantId: TENANT_ID,
    brokerAccountId: "brk_ang_neha",
    direction: "pay_in",
    amount: 500_000,
    transferDate: "2026-12-10",
    mode: "UPI",
    reference: null,
    reportedBy: "Neha Desai",
    reportedAt: "2026-12-10T09:05:00+05:30",
    status: "reported",
    note: "Not yet visible in Angel funds",
  },
];

/** Available cash per our books vs Angel's getRMS, per account (mock). */
export const fundsPosition: { brokerAccountId: string; recordedAvailable: number; brokerAvailable: number | null }[] = [
  { brokerAccountId: "brk_ang_vijay", recordedAvailable: 8_000_000, brokerAvailable: 8_000_000 },
  { brokerAccountId: "brk_ang_kunal", recordedAvailable: 4_200_000, brokerAvailable: 5_700_000 },
  { brokerAccountId: "brk_ang_neha", recordedAvailable: 1_300_000, brokerAvailable: 800_000 },
  { brokerAccountId: "brk_ang_huf", recordedAvailable: 2_100_000, brokerAvailable: null },
];
