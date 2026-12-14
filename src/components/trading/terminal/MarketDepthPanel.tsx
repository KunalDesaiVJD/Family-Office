import type { QuoteView } from "@/server/data/market";
import { price } from "./format";

const qty = (v: number) => v.toLocaleString("en-IN");

/** Best 5 bids and offers with totals, then the day's key figures. */
export function MarketDepthPanel({ quote }: { quote: QuoteView }) {
  const { buy, sell } = quote.depth;
  const maxQ = Math.max(1, ...buy.map((l) => l.quantity), ...sell.map((l) => l.quantity));
  const rows = Array.from({ length: 5 }, (_, i) => ({ b: buy[i], s: sell[i] }));
  const total = quote.totBuyQty + quote.totSellQty;
  const buyShare = total ? (quote.totBuyQty / total) * 100 : 50;

  const stats: [string, string][] = [
    ["Open", price(quote.open)],
    ["High", price(quote.high)],
    ["Low", price(quote.low)],
    ["Prev. close", price(quote.prevClose)],
    ["Volume", qty(quote.volume)],
    ["Avg. price", price(quote.avgPrice)],
    ["Last traded qty", qty(quote.lastQty)],
    ["Upper circuit", price(quote.upperCircuit)],
    ["Lower circuit", price(quote.lowerCircuit)],
    ["52W high", price(quote.week52High)],
    ["52W low", price(quote.week52Low)],
  ];

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Market depth</div>
        <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
          {(["buy", "sell"] as const).map((side) => (
            <div key={side}>
              <div className="grid grid-cols-3 border-b border-line pb-1 font-medium text-muted">
                <span>{side === "buy" ? "Bid" : "Offer"}</span>
                <span className="text-center">Orders</span>
                <span className="text-right">Qty</span>
              </div>
              {rows.map(({ b, s }, i) => {
                const l = side === "buy" ? b : s;
                return (
                  <div key={i} className="relative grid grid-cols-3 py-1">
                    {l && (
                      <span
                        className={`absolute inset-y-0.5 ${side === "buy" ? "right-0 bg-emerald-500/10" : "right-0 bg-red-500/10"} rounded`}
                        style={{ width: `${(l.quantity / maxQ) * 100}%` }}
                      />
                    )}
                    <span className={`relative ${side === "buy" ? "text-emerald-600" : "text-red-500"}`}>{l ? price(l.price) : "–"}</span>
                    <span className="relative text-center text-muted">{l ? l.orders : ""}</span>
                    <span className="relative text-right text-ink">{l ? qty(l.quantity) : ""}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs tabular-nums">
          <span className="text-emerald-600">Total bids {qty(quote.totBuyQty)}</span>
          <span className="text-red-500">Total offers {qty(quote.totSellQty)}</span>
        </div>
        <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-red-500/70">
          <div className="bg-emerald-500" style={{ width: `${buyShare}%` }} />
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {stats.map(([k, v]) => (
          <div key={k} className="flex justify-between border-b border-line/70 pb-1">
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
