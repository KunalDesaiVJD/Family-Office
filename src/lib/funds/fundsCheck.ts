// Pre-trade funds check. Angel's live funds (SmartAPI getRMS) decide whether
// Angel will accept the order; the Funds Register is our own record of every
// deposit and withdrawal. When the two disagree, the user is asked to report
// the missing deposit or withdrawal with its date.

import { formatINR } from "@/lib/format";
import type { FundsCheckMessage, FundsCheckResult, FundTransfer } from "@/types/funds";

/** Difference below which Angel and our record are treated as equal (rupees). */
export const DEFAULT_TOLERANCE = 1_000;

const ADD_FUNDS =
  "Please add funds to Angel. If you have already added them, report the deposit in the Funds Register with the date and amount.";

/** Net money reported into the account (pay-ins minus pay-outs). */
export function netReportedTransfers(transfers: readonly FundTransfer[], brokerAccountId: string): number {
  return transfers
    .filter((t) => t.brokerAccountId === brokerAccountId)
    .reduce((acc, t) => acc + (t.direction === "pay_in" ? t.amount : -t.amount), 0);
}

export interface FundsCheckInput {
  /** Funds needed for this order (0 for a sell from holdings). */
  required: number;
  /** Available cash per our books: opening balance + register + trade settlements. */
  recordedAvailable: number;
  /** Available cash from Angel's getRMS, or null when Angel cannot be reached. */
  brokerAvailable: number | null;
  tolerance?: number;
}

export function checkFunds({
  required,
  recordedAvailable,
  brokerAvailable,
  tolerance = DEFAULT_TOLERANCE,
}: FundsCheckInput): FundsCheckResult {
  const messages: FundsCheckMessage[] = [];

  if (brokerAvailable === null) {
    // Angel unreachable: fall back to our own record, and say so.
    if (required > recordedAvailable) {
      return {
        allowed: false,
        messages: [
          {
            code: "recorded_insufficient",
            severity: "error",
            text: `Funds Register shows ${formatINR(recordedAvailable)} available, but this order needs ${formatINR(required)}. ${ADD_FUNDS}`,
          },
        ],
      };
    }
    return {
      allowed: true,
      messages: [
        {
          code: "broker_unavailable",
          severity: "warning",
          text: "Angel's funds could not be confirmed right now, so the Funds Register was used. Angel may still reject the order.",
        },
      ],
    };
  }

  const gap = brokerAvailable - recordedAvailable;
  if (gap > tolerance) {
    messages.push({
      code: "unreported_deposit",
      severity: "warning",
      text: `Angel shows ${formatINR(gap)} more than the Funds Register. Please report the deposit with its date.`,
    });
  } else if (-gap > tolerance) {
    messages.push({
      code: "unreported_withdrawal",
      severity: "warning",
      text: `Angel shows ${formatINR(-gap)} less than the Funds Register. Please report the withdrawal with its date.`,
    });
  }

  if (required > brokerAvailable) {
    return {
      allowed: false,
      messages: [
        {
          code: "broker_insufficient",
          severity: "error",
          text: `Insufficient funds in Angel: ${formatINR(brokerAvailable)} available, this order needs ${formatINR(required)}. ${ADD_FUNDS}`,
        },
        ...messages,
      ],
    };
  }

  return {
    allowed: true,
    messages: messages.length ? messages : [{ code: "ok", severity: "info", text: "Funds available in Angel." }],
  };
}
