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

/** Trading hours by exchange, India time, minutes since midnight. */
const SESSION_MINUTES: Record<string, [number, number]> = {
  NSE: [9 * 60, 15 * 60 + 30],
  BSE: [9 * 60, 15 * 60 + 30],
  NFO: [9 * 60 + 15, 15 * 60 + 30],
  BFO: [9 * 60 + 15, 15 * 60 + 30],
  CDS: [9 * 60, 17 * 60],
  MCX: [9 * 60, 23 * 60 + 55],
};

const fmtMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Why an exchange is closed right now, or null when it is open. Exchange
 * holidays are not known here; Angel's own rejection covers those.
 */
export function marketClosedReason(exchange: string, now = Date.now()): string | null {
  const session = SESSION_MINUTES[exchange.toUpperCase()];
  if (!session) return null;
  const ist = new Date(now + 330 * 60_000);
  const day = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const hours = `${fmtMinutes(session[0])} to ${fmtMinutes(session[1])}`;
  if (day === 0 || day === 6) return `${exchange} is closed on weekends. Orders can be placed on weekdays, ${hours} India time.`;
  if (minutes < session[0] || minutes >= session[1]) return `${exchange} is closed now. Orders can be placed ${hours} India time.`;
  return null;
}

/** A limit price outside today's circuit limits is rejected by the exchange. */
export function priceBandProblem(price: number, lower: number, upper: number): string | null {
  if (!(lower > 0) || !(upper > 0) || !(price > 0)) return null;
  if (price > upper) return `Price ${price} is above today's upper circuit of ${upper}. The exchange would reject it.`;
  if (price < lower) return `Price ${price} is below today's lower circuit of ${lower}. The exchange would reject it.`;
  return null;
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
