// One stock across every family account: which symbols count as the same
// share, and how a multi-account order's quantity is split. Pure functions.

/** "SBIN-EQ", "sbin", "SBIN-BE" all mean SBIN. */
export function baseSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/-(EQ|BE|BZ|BL|SM|ST|IL|T)$/, "");
}

export interface StockKey {
  base: string;
  isins: ReadonlySet<string>;
}

/** Whether a trade, lot or holding row is this stock (by ISIN when known, else by symbol). */
export function isSameStock(row: { symbol: string; isin?: string | null }, key: StockKey): boolean {
  if (row.isin && key.isins.has(row.isin)) return true;
  return baseSymbol(row.symbol) === key.base;
}

export type QuantityMode = "HOLDING" | "SAME" | "CUSTOM";

export interface AccountLine {
  brokerAccountId: string;
  /** Shares Angel shows in the demat (or our books, when Angel has not synced). */
  held: number;
}

/**
 * Quantity per selected account. HOLDING sells each account's whole holding
 * (a buy needs SAME or CUSTOM); SAME uses one number for every account;
 * CUSTOM takes each account's own number. Accounts with 0 are dropped.
 */
export function splitQuantity(
  selected: readonly AccountLine[],
  mode: QuantityMode,
  side: "BUY" | "SELL",
  same: number,
  custom: Readonly<Record<string, number>>,
): { brokerAccountId: string; quantity: number }[] {
  return selected
    .map((a) => {
      let q = 0;
      if (mode === "HOLDING") q = side === "SELL" ? a.held : 0;
      else if (mode === "SAME") q = same;
      else q = custom[a.brokerAccountId] ?? 0;
      return { brokerAccountId: a.brokerAccountId, quantity: Math.floor(Number.isFinite(q) ? q : 0) };
    })
    .filter((l) => l.quantity > 0);
}

/** Weighted average cost of open lots: sum(qty x price) / sum(qty). */
export function averageCost(lots: readonly { quantity: number; price: number }[]): number {
  const qty = lots.reduce((s, l) => s + l.quantity, 0);
  return qty > 0 ? lots.reduce((s, l) => s + l.quantity * l.price, 0) / qty : 0;
}
