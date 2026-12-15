// Tally sync & reconciliation domain types.

export type SyncState = "synced" | "pending" | "error" | "never";

export interface TallyCompany {
  id: string;
  tenantId: string;
  entityId: string;
  companyName: string;
  gstin: string;
  financialYear: string;
  lastSyncedAt: string;
  syncState: SyncState;
  ledgerCount: number;
  closingBalance: number;
}

export type ExceptionSeverity = "low" | "medium" | "high";
export type ExceptionStatus = "open" | "in_review" | "resolved";

export interface ReconciliationException {
  id: string;
  tenantId: string;
  source: string;
  description: string;
  severity: ExceptionSeverity;
  amount: number;
  status: ExceptionStatus;
  raisedAt: string;
}

// Angel -> Tally link, posting queue and matching results.

export interface TallyLinkedCompany {
  id: string;
  companyName: string;
  clientCode: string;
  ownerName: string;
  brokerLedger: string;
  investmentLedger: string;
  chargesLedger: string;
  bankLedger: string;
  autoPost: boolean;
  postFrom: string;
  tallyOnline: boolean;
  lastSyncedAt: string;
  /** Tally broker balance today; positive = Angel owes the client. */
  brokerBalance: number;
  angelBalance: number | null;
  angelBalanceDate: string;
  brokerBalanceOnAngelDate: number | null;
}

export type TallyPostingStatus = "pending" | "approved" | "posted" | "in_tally" | "failed" | "rejected";

export interface TallyPostingLine {
  item: string;
  side: "BUY" | "SELL" | "IN" | "OUT";
  quantity: number;
  amount: number;
}

export interface TallyPostingRow {
  id: string;
  tallyCompanyId: string;
  key: string;
  kind: "trades" | "charges" | "funds_in" | "funds_out" | "bonus" | "split";
  voucherDate: string;
  voucherType: string;
  amount: number;
  angelAmount: number;
  lines: TallyPostingLine[];
  source: string;
  estimated: boolean;
  status: TallyPostingStatus;
  tallyVoucher: string;
  error: string;
  postedAt: string;
}

export type TallyCheckArea = "TRADE_DAY" | "CHARGE" | "FUNDS" | "HOLDING" | "BALANCE" | "PNL";
export type TallyCheckStatus = "matched" | "difference" | "waiting";

export interface TallyCheckRow {
  id: string;
  tallyCompanyId: string;
  area: TallyCheckArea;
  checkDate: string;
  label: string;
  angelValue: number | null;
  tallyValue: number | null;
  difference: number | null;
  status: TallyCheckStatus;
  reason: string;
}
