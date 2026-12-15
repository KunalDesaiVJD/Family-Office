// Price alert rules shared by the portal (form hints) and the office PC
// engine (which checks live prices every second). Pure functions.

export type AlertCondition = "ABOVE" | "BELOW";

/** A quote older than this is not trusted to trigger an alert (feed down, market shut). */
export const ALERT_QUOTE_MAX_AGE_MS = 2 * 60_000;

/** Whether the last traded price has reached the alert level. */
export function alertReached(condition: AlertCondition, level: number, ltp: number): boolean {
  if (!(ltp > 0) || !(level > 0)) return false;
  return condition === "ABOVE" ? ltp >= level : ltp <= level;
}

/** Plain words for an alert: "RELIANCE at or above 1,320.00". */
export function describeAlert(symbol: string, condition: AlertCondition, level: number): string {
  const price = level.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol} at or ${condition === "ABOVE" ? "above" : "below"} ${price}`;
}

/** Problems with a new alert, or null when it can be saved. */
export function alertProblem(level: number, ltp: number | null): string | null {
  if (!Number.isFinite(level) || level <= 0) return "Enter a price above zero.";
  if (ltp && ltp > 0 && Math.abs(level - ltp) / ltp > 0.5) return "That price is more than 50% away from the last price. Check the number.";
  return null;
}
