// Questions the portal asks the office PC, which alone may call Angel. The
// portal writes an EngineRequest row; the engine answers it in a second or two.

export const ENGINE_REQUEST_KINDS = ["OPTION_CHAIN", "MOVERS", "ESTIMATE"] as const;
export type EngineRequestKind = (typeof ENGINE_REQUEST_KINDS)[number];

export type ExpiryBucket = "NEAR" | "NEXT" | "FAR";

export interface OptionChainParams {
  name: string;
  expiry: string;
  /** Strikes to show on each side of the at-the-money strike. */
  width: number;
  underlying: { exchange: string; token: string } | null;
  contracts: { exchange: string; token: string; strike: number; type: "CE" | "PE" }[];
}

export interface OptionChainResult {
  spot: number;
  spotChangePct: number;
  greeks: Record<string, unknown>[];
  quotes: Record<string, unknown>[];
  fetchedAt: string;
}

export interface MoversParams {
  expiry: ExpiryBucket;
}

export interface MoverRow {
  symbol: string;
  token: string;
  ltp: number;
  changePct: number;
  oi: number;
  oiChange: number;
}

export interface MoversResult {
  priceGainers: MoverRow[];
  priceLosers: MoverRow[];
  oiGainers: MoverRow[];
  oiLosers: MoverRow[];
  longBuildUp: MoverRow[];
  shortBuildUp: MoverRow[];
  shortCovering: MoverRow[];
  longUnwinding: MoverRow[];
  pcr: { symbol: string; pcr: number }[];
  fetchedAt: string;
}

export interface EstimateLeg {
  exchange: string;
  token: string;
  symbol: string;
  side: "BUY" | "SELL";
  productType: string;
  quantity: number;
  price: number;
}

export interface EstimateParams {
  brokerAccountId: string;
  legs: EstimateLeg[];
}

export interface EstimateResult {
  marginRequired: number | null;
  charges: number | null;
  tradeValue: number;
  chargeBreakup: { name: string; amount: number }[];
  /** Why a part could not be worked out (Angel refused it), if so. */
  notes: string[];
}
