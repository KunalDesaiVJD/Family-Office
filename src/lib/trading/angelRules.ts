// Pure Angel One trading rules shared by the portal (order ticket) and the
// office PC's order worker. No I/O here, so both sides apply the same rules.

export type DbTradingSegment =
  | "EQUITY_CASH"
  | "EQUITY_DERIVATIVES"
  | "CURRENCY_DERIVATIVES"
  | "COMMODITY";

export type DbOrderStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "QUEUED"
  | "SUBMITTING"
  | "PLACED"
  | "PARTIALLY_FILLED"
  | "EXECUTED"
  | "REJECTED"
  | "CANCELLED";

export type DbRejectionReason =
  | "INSUFFICIENT_FUNDS"
  | "INSUFFICIENT_HOLDINGS"
  | "PRICE_BAND"
  | "QUANTITY"
  | "MARKET_CLOSED"
  | "OTHER";

/** Exchanges Angel's SmartAPI trades on, as written in its scrip master. */
export const ANGEL_EXCHANGES = ["NSE", "BSE", "NFO", "BFO", "CDS", "MCX"] as const;
export type AngelExchange = (typeof ANGEL_EXCHANGES)[number];

export function segmentForExchange(exchange: string): DbTradingSegment | null {
  switch (exchange.toUpperCase()) {
    case "NSE":
    case "BSE":
      return "EQUITY_CASH";
    case "NFO":
    case "BFO":
      return "EQUITY_DERIVATIVES";
    case "CDS":
    case "BCD":
      return "CURRENCY_DERIVATIVES";
    case "MCX":
    case "NCDEX":
      return "COMMODITY";
    default:
      return null;
  }
}

/** Angel product types allowed per segment (no bracket or margin products). */
export const PRODUCT_TYPES: Record<DbTradingSegment, readonly string[]> = {
  EQUITY_CASH: ["DELIVERY", "INTRADAY"],
  EQUITY_DERIVATIVES: ["CARRYFORWARD", "INTRADAY"],
  CURRENCY_DERIVATIVES: ["CARRYFORWARD", "INTRADAY"],
  COMMODITY: ["CARRYFORWARD", "INTRADAY"],
};

export const PRODUCT_LABELS: Record<string, string> = {
  DELIVERY: "Delivery (CNC)",
  INTRADAY: "Intraday (MIS)",
  CARRYFORWARD: "Carry forward (NRML)",
};

export interface TicketInput {
  segment: DbTradingSegment;
  productType: string;
  quantity: number;
  limitPrice: number;
  lotSize: number;
  tickSize: number;
}

/** Problems with an order ticket, in plain words. Empty when it is valid. */
export function validateTicket(t: TicketInput): string[] {
  const errors: string[] = [];
  if (!PRODUCT_TYPES[t.segment].includes(t.productType)) {
    errors.push("This product type is not allowed for this segment.");
  }
  if (!Number.isInteger(t.quantity) || t.quantity <= 0) {
    errors.push("Quantity must be a whole number above zero.");
  } else if (t.lotSize > 1 && t.quantity % t.lotSize !== 0) {
    errors.push(`Quantity must be a multiple of the lot size (${t.lotSize}).`);
  }
  if (!(t.limitPrice > 0)) {
    errors.push("Enter a limit price above zero. Only limit orders are allowed.");
  } else if (t.tickSize > 0) {
    const ticks = t.limitPrice / t.tickSize;
    if (Math.abs(ticks - Math.round(ticks)) > 1e-6) {
      errors.push(`Price must be in steps of ${t.tickSize}.`);
    }
  }
  return errors;
}

/** Angel's scrip master gives tick size in paise ("5.000000" = Rs 0.05). */
export function tickSizeInRupees(rawPaise: number): number {
  if (!Number.isFinite(rawPaise) || rawPaise <= 0) return 0.05;
  return rawPaise / 100;
}

/** Order tag sent to Angel: under 20 characters and unique per order. */
export function orderTagFor(orderId: string): string {
  return `fw${orderId.slice(-16)}`;
}

/** Map Angel's order status text to our order status. */
export function mapAngelStatus(
  angelStatus: string,
  filledQty: number,
  totalQty: number,
): DbOrderStatus {
  const s = angelStatus.trim().toLowerCase();
  if (s === "complete" || s === "completed" || s === "traded") return "EXECUTED";
  if (s === "rejected") return "REJECTED";
  // Cancelled after a part fill stays CANCELLED; filledQuantity shows the part.
  if (s === "cancelled" || s === "canceled") return "CANCELLED";
  if (filledQty > 0 && filledQty < totalQty) return "PARTIALLY_FILLED";
  // open, open pending, validation pending, put order req received,
  // after market order req received, modified, trigger pending ...
  return "PLACED";
}

/** Whether an order can still change on Angel's side. */
export function isOpenOnBroker(status: DbOrderStatus): boolean {
  return status === "PLACED" || status === "PARTIALLY_FILLED" || status === "SUBMITTING";
}

/** Our rejection category for Angel's rejection text. */
export function rejectionReasonFor(text: string): DbRejectionReason {
  const t = text.toLowerCase();
  if (t.includes("insufficient fund") || t.includes("margin") || t.includes("funds")) return "INSUFFICIENT_FUNDS";
  if (t.includes("holding") || t.includes("tpin") || t.includes("edis") || t.includes("authoriz") || t.includes("authoris")) return "INSUFFICIENT_HOLDINGS";
  if (t.includes("circuit") || t.includes("price band") || t.includes("price range") || t.includes("dpr")) return "PRICE_BAND";
  if (t.includes("quantity") || t.includes("lot") || t.includes("freeze")) return "QUANTITY";
  if (t.includes("market closed") || t.includes("market is closed") || t.includes("session")) return "MARKET_CLOSED";
  return "OTHER";
}

export const REJECTION_LABELS: Record<DbRejectionReason, string> = {
  INSUFFICIENT_FUNDS: "Not enough funds with Angel",
  INSUFFICIENT_HOLDINGS: "Not enough shares or not authorised (TPIN/eDIS)",
  PRICE_BAND: "Outside the price band",
  QUANTITY: "Quantity not allowed",
  MARKET_CLOSED: "Market closed",
  OTHER: "Rejected",
};
