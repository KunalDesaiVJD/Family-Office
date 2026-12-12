// Turns Angel's order status and rejection text into a clear outcome for the
// user. Every order is tracked until it is executed, rejected or cancelled.

import type { OrderOutcome, OrderOutcomeState, RejectionReason } from "@/types/funds";

const REASON_RULES: { reason: RejectionReason; pattern: RegExp; message: string }[] = [
  // Checked before funds: "insufficient quantity/holdings" is not a funds problem.
  {
    reason: "insufficient_holdings",
    pattern: /insufficient (quantity|holding)|short sell|holding.*not available|no holdings?/i,
    message: "Order not confirmed: the account does not hold enough shares to sell.",
  },
  {
    reason: "insufficient_funds",
    pattern: /insufficient|margin|fund|rms.*(limit|exceed)/i,
    message:
      "Order not confirmed by Angel due to insufficient funds. Please add funds to Angel, then report the deposit in the Funds Register with the date and amount.",
  },
  {
    reason: "price_band",
    pattern: /circuit|price band|price range|dpr|lpp/i,
    message: "Order not confirmed: the limit price is outside the exchange's allowed price band.",
  },
  {
    reason: "quantity",
    pattern: /freeze|lot size|multiple of|quantity/i,
    message: "Order not confirmed: the quantity breaks the lot size or freeze limit.",
  },
  {
    reason: "market_closed",
    pattern: /market (is )?closed|outside.*(market|trading) hours|after market|amo/i,
    message: "Order not confirmed: the market is closed for this segment.",
  },
];

function stateFrom(status: string, filledQty: number, quantity: number): OrderOutcomeState {
  const s = status.trim().toLowerCase();
  if (s === "rejected") return "rejected";
  if (s === "cancelled" || s === "canceled") return filledQty > 0 ? "partially_filled" : "cancelled";
  if (s === "complete" || s === "completed" || s === "executed") return "executed";
  if (filledQty > 0 && filledQty < quantity) return "partially_filled";
  return "open";
}

export function classifyOrderOutcome(input: {
  status: string;
  brokerText?: string | null;
  filledQty?: number;
  quantity?: number;
}): OrderOutcome {
  const brokerText = (input.brokerText ?? "").trim();
  const filled = input.filledQty ?? 0;
  const qty = input.quantity ?? 0;
  const state = stateFrom(input.status, filled, qty);

  if (state === "rejected") {
    const rule = REASON_RULES.find((r) => r.pattern.test(brokerText));
    return {
      state,
      reason: rule?.reason ?? "other",
      message: rule?.message ?? `Order not confirmed by Angel${brokerText ? `: ${brokerText}` : "."}`,
      brokerText,
    };
  }

  const messages: Record<Exclude<OrderOutcomeState, "rejected">, string> = {
    executed: "Order executed by Angel.",
    partially_filled: `Order partly executed: ${filled} of ${qty} filled.`,
    open: "Order placed with Angel and waiting to be executed.",
    cancelled: "Order cancelled before execution.",
  };
  return { state, reason: null, message: messages[state], brokerText };
}
