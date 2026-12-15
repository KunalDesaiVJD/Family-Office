import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, iso, lower, num } from "./mappers";
import { netReportedTransfers } from "@/lib/funds/fundsCheck";
import { LEDGER_REPORTER } from "@/lib/funds/ledgerFunds";
import type { FundTransfer } from "@/types/funds";
import { listBrokerAccounts } from "./brokers";

export function listFundTransfers(): Promise<FundTransfer[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().fundTransfer.findMany({
      where: { tenantId },
      orderBy: { transferDate: "desc" },
    });
    const users = await getDb().user.findMany({ where: { tenantId }, select: { id: true, name: true } });
    const userName = new Map(users.map((u) => [u.id, u.name]));
    return rows.map((t) => ({
      id: t.id,
      tenantId: t.tenantId,
      brokerAccountId: t.brokerAccountId,
      direction: lower(t.direction),
      amount: num(t.amount),
      transferDate: day(t.transferDate),
      mode: t.mode,
      reference: t.reference?.startsWith("angel-ledger:") ? "Angel ledger" : t.reference,
      reportedBy: t.reportedById === LEDGER_REPORTER ? "Angel ledger (automatic)" : (userName.get(t.reportedById) ?? t.reportedById),
      reportedAt: iso(t.createdAt),
      status: lower(t.status),
      note: t.note,
    }));
  });
}

export interface FundsPosition {
  brokerAccountId: string;
  /** Net deposits less withdrawals reported in the Funds Register. */
  recordedAvailable: number;
  /** Angel's available cash from the last getRMS sync; null if never synced. */
  brokerAvailable: number | null;
}

export async function getFundsPositions(transfers: readonly FundTransfer[]): Promise<FundsPosition[]> {
  const accounts = await listBrokerAccounts();
  return accounts
    .filter((a) => a.broker === "Angel One")
    .map((a) => ({
      brokerAccountId: a.id,
      recordedAvailable: netReportedTransfers(transfers, a.id),
      // Live getRMS cash only; a statement's ledger balance is shown separately, never checked against.
      brokerAvailable: a.lastSyncedAt && a.valuationSource !== "statement" ? a.cashBalance : null,
    }));
}
