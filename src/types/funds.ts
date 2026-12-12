// Funds register: every deposit into, or withdrawal from, a broker account is
// reported here with its date, so our books match Angel's ledger.

export type FundDirection = "pay_in" | "pay_out";

export type FundTransferStatus =
  /** Reported by a user, not yet seen in Angel's funds. */
  | "reported"
  /** Matched against Angel's available funds or ledger. */
  | "confirmed"
  /** Angel's figures disagree with this entry. */
  | "mismatch";

export interface FundTransfer {
  id: string;
  tenantId: string;
  brokerAccountId: string;
  direction: FundDirection;
  /** Rupees, always positive. */
  amount: number;
  /** ISO date the money moved. */
  transferDate: string;
  /** e.g. NEFT, UPI, IMPS, payout request. */
  mode: string;
  reference: string | null;
  reportedBy: string;
  reportedAt: string;
  status: FundTransferStatus;
  note: string | null;
}

export type FundsCheckCode =
  | "ok"
  | "broker_insufficient"
  | "recorded_insufficient"
  | "broker_unavailable"
  | "unreported_deposit"
  | "unreported_withdrawal";

export interface FundsCheckMessage {
  code: FundsCheckCode;
  severity: "error" | "warning" | "info";
  text: string;
}

export interface FundsCheckResult {
  allowed: boolean;
  messages: FundsCheckMessage[];
}

export type OrderOutcomeState =
  | "executed"
  | "partially_filled"
  | "open"
  | "rejected"
  | "cancelled";

export type RejectionReason =
  | "insufficient_funds"
  | "insufficient_holdings"
  | "price_band"
  | "quantity"
  | "market_closed"
  | "other";

export interface OrderOutcome {
  state: OrderOutcomeState;
  reason: RejectionReason | null;
  /** The message shown to the user on the order and in alerts. */
  message: string;
  /** Angel's own text, kept for the audit log. */
  brokerText: string;
}
