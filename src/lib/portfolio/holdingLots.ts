// Which purchase lots make up the quantity Angel shows for one stock in one
// account. Angel's holdings are the truth for quantity; our books (trades from
// contract notes, statements and SmartAPI, plus approved opening positions)
// supply the buy dates. Pure functions, no I/O.

import { isLongTerm, longTermFrom } from "./holdingPeriod";

export interface BuyLot {
  buyDate: string;
  quantity: number;
  price: number;
  source: "trade" | "opening";
}

export interface MatchedLots {
  lots: BuyLot[];
  /** Quantity Angel holds for which no buy date is on record. */
  unknownQuantity: number;
}

const byDate = (a: BuyLot, b: BuyLot) => a.buyDate.localeCompare(b.buyDate);

/**
 * Trim or fill the book lots to Angel's quantity. Sales use the oldest shares
 * first (FIFO), so extra book quantity is removed from the oldest lots, and a
 * shortfall is filled from the newest part of the opening positions.
 */
export function matchLots(angelQuantity: number, tradeLots: BuyLot[], openingLots: BuyLot[]): MatchedLots {
  const target = Math.max(0, angelQuantity);
  const trades = tradeLots.filter((l) => l.quantity > 0).sort(byDate);
  let total = trades.reduce((t, l) => t + l.quantity, 0);

  // More in the books than at Angel: a sale is missing from the books.
  let excess = total - target;
  const kept: BuyLot[] = [];
  for (const lot of trades) {
    if (excess >= lot.quantity) {
      excess -= lot.quantity;
      continue;
    }
    kept.push(excess > 0 ? { ...lot, quantity: lot.quantity - excess } : lot);
    excess = 0;
  }
  total = kept.reduce((t, l) => t + l.quantity, 0);

  // Less in the books than at Angel: shares held from before our records.
  let gap = target - total;
  const opening: BuyLot[] = [];
  for (const lot of openingLots.filter((l) => l.quantity > 0).sort(byDate).reverse()) {
    if (gap <= 0) break;
    const take = Math.min(gap, lot.quantity);
    opening.unshift({ ...lot, quantity: take });
    gap -= take;
  }
  return { lots: [...opening, ...kept], unknownQuantity: Math.max(0, gap) };
}

export interface TermSplit {
  longQuantity: number;
  shortQuantity: number;
  /** Cost of each part, for the gain each would give. */
  longCost: number;
  shortCost: number;
  /** Earliest date a short-term lot becomes long-term, if any. */
  nextLongTermOn: string | null;
}

/** Split lots into long-term and short-term for a sale on saleDate. */
export function splitByTerm(lots: BuyLot[], saleDate: string): TermSplit {
  const out: TermSplit = { longQuantity: 0, shortQuantity: 0, longCost: 0, shortCost: 0, nextLongTermOn: null };
  for (const lot of lots) {
    if (isLongTerm(lot.buyDate, saleDate)) {
      out.longQuantity += lot.quantity;
      out.longCost += lot.quantity * lot.price;
    } else {
      out.shortQuantity += lot.quantity;
      out.shortCost += lot.quantity * lot.price;
      const on = longTermFrom(lot.buyDate);
      if (!out.nextLongTermOn || on < out.nextLongTermOn) out.nextLongTermOn = on;
    }
  }
  return out;
}

export interface SaleOutcome {
  longQuantity: number;
  shortQuantity: number;
  /** Shares sold that have no buy date on record. */
  unknownQuantity: number;
  longGain: number;
  shortGain: number;
}

/**
 * What a sale of `quantity` shares at `price` on saleDate would be for tax.
 * The depository delivers the oldest shares first (FIFO); shares with no buy
 * date on record are older than every lot we know, so they go first.
 */
export function fifoSale(lots: BuyLot[], unknownQuantity: number, quantity: number, saleDate: string, price: number): SaleOutcome {
  const out: SaleOutcome = { longQuantity: 0, shortQuantity: 0, unknownQuantity: 0, longGain: 0, shortGain: 0 };
  let left = Math.max(0, quantity);
  out.unknownQuantity = Math.min(left, unknownQuantity);
  left -= out.unknownQuantity;
  for (const lot of [...lots].sort(byDate)) {
    if (left <= 0) break;
    const q = Math.min(left, lot.quantity);
    const gain = q * (price - lot.price);
    if (isLongTerm(lot.buyDate, saleDate)) {
      out.longQuantity += q;
      out.longGain += gain;
    } else {
      out.shortQuantity += q;
      out.shortGain += gain;
    }
    left -= q;
  }
  return out;
}
