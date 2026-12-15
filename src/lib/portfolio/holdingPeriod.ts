// Holding period of listed equity shares for capital gains (Income-tax Act,
// 2025, s.198 / old Act s.112A): long-term when held for MORE than 12 months,
// counted from the day after purchase to the day of sale. Calendar months,
// not 365 days, so a leap year does not shift the date. Pure functions.

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}

function fmt(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The first sale date (YYYY-MM-DD) on which shares bought on buyDate are long-term. */
export function longTermFrom(buyDate: string): string {
  const [y, m, d] = parts(buyDate);
  // Same calendar date a year later (29 Feb becomes 28 Feb), then one day more.
  const last = new Date(Date.UTC(y + 1, m, 0)).getUTCDate();
  const anniversary = new Date(Date.UTC(y + 1, m - 1, Math.min(d, last)));
  anniversary.setUTCDate(anniversary.getUTCDate() + 1);
  return fmt(anniversary.getUTCFullYear(), anniversary.getUTCMonth() + 1, anniversary.getUTCDate());
}

/** Whether a sale on saleDate of shares bought on buyDate is long-term. */
export function isLongTerm(buyDate: string, saleDate: string): boolean {
  return saleDate.slice(0, 10) >= longTermFrom(buyDate);
}

/** Indian financial year of a date, e.g. "2026-27". */
export function financialYearOf(date: string): string {
  const [y, m] = parts(date);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
