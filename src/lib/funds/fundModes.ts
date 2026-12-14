/** How money moves into or out of an Angel account. */
export const FUND_MODES = ["NEFT", "RTGS", "IMPS", "UPI", "Payout request", "Quarterly settlement", "Other"] as const;
export type FundMode = (typeof FUND_MODES)[number];
