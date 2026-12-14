import type { TradingSegment } from "@/types/controlPanel";

export const SEGMENT_LABELS: Record<TradingSegment, string> = {
  equity_cash: "Equity cash",
  equity_derivatives: "Equity F&O",
  currency_derivatives: "Currency",
  commodity: "Commodity",
};
