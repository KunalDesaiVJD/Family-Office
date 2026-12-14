// Checks for a good-till-triggered (GTT) rule before it is saved. Angel runs
// GTT only for NSE and BSE equity in the delivery product; when the price
// touches the trigger, Angel places a LIMIT order at the limit price.

export type GttKind = "SINGLE" | "OCO";

export interface GttInput {
  exchange: string;
  productType: string;
  side: "BUY" | "SELL";
  kind: GttKind;
  quantity: number;
  tickSize: number;
  /** Last traded price, when known, to check the trigger direction. */
  ltp: number | null;
  single?: { trigger: number; limit: number };
  target?: { trigger: number; limit: number };
  stopLoss?: { trigger: number; limit: number };
}

export const GTT_EXCHANGES = ["NSE", "BSE"] as const;

const onTick = (price: number, tick: number) => {
  if (!(tick > 0)) return true;
  const steps = price / tick;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};

function checkPair(label: string, p: { trigger: number; limit: number } | undefined, tick: number, errors: string[]) {
  if (!p || !(p.trigger > 0) || !(p.limit > 0)) {
    errors.push(`Enter the ${label} trigger and limit price.`);
    return;
  }
  if (!onTick(p.trigger, tick) || !onTick(p.limit, tick)) {
    errors.push(`The ${label} prices must be in steps of ${tick}.`);
  }
}

export function validateGtt(g: GttInput): string[] {
  const errors: string[] = [];
  if (!(GTT_EXCHANGES as readonly string[]).includes(g.exchange)) {
    errors.push("Angel runs GTT only for NSE and BSE shares.");
  }
  if (g.productType !== "DELIVERY") errors.push("GTT works only with the delivery product.");
  if (!Number.isInteger(g.quantity) || g.quantity <= 0) errors.push("Quantity must be a whole number above zero.");

  if (g.kind === "SINGLE") {
    checkPair("", g.single, g.tickSize, errors);
    if (g.single && g.ltp && g.ltp > 0 && g.single.trigger === g.ltp) {
      errors.push("The trigger must differ from the current price.");
    }
  } else {
    checkPair("target", g.target, g.tickSize, errors);
    checkPair("stop-loss", g.stopLoss, g.tickSize, errors);
    if (g.target && g.stopLoss && errors.length === 0) {
      // Selling held shares: target above the price, stop-loss below it.
      // Buying back a short: the other way round.
      const ok = g.side === "SELL" ? g.target.trigger > g.stopLoss.trigger : g.target.trigger < g.stopLoss.trigger;
      if (!ok) {
        errors.push(
          g.side === "SELL"
            ? "For a sell, the target trigger must be above the stop-loss trigger."
            : "For a buy, the target trigger must be below the stop-loss trigger.",
        );
      } else if (g.ltp && g.ltp > 0) {
        const between = g.side === "SELL"
          ? g.stopLoss.trigger < g.ltp && g.ltp < g.target.trigger
          : g.target.trigger < g.ltp && g.ltp < g.stopLoss.trigger;
        if (!between) errors.push("The current price must sit between the target and stop-loss triggers.");
      }
    }
  }
  return errors;
}

/** Map Angel's GTT rule status to ours. */
export function mapGttStatus(text: string): "ACTIVE" | "TRIGGERED" | "CANCELLED" | "EXPIRED" | null {
  const s = text.trim().toUpperCase();
  if (s === "NEW" || s === "ACTIVE") return "ACTIVE";
  if (s === "SENTTOEXCHANGE" || s === "TRIGGERED" || s === "EXECUTED") return "TRIGGERED";
  if (s === "CANCELLED" || s === "CANCELED") return "CANCELLED";
  if (s === "EXPIRED") return "EXPIRED";
  return null;
}
