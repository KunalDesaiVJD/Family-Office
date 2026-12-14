import { ROUTES } from "@/config/routes";
import { baseSymbol } from "./stockView";

/** Where a stock's page lives: one share across every family account. */
export function stockHref(symbol: string): string {
  return `${ROUTES.stockView}?s=${encodeURIComponent(baseSymbol(symbol))}`;
}
