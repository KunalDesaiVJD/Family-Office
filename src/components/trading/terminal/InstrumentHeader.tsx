import Link from "next/link";

import { ROUTES } from "@/config/routes";
import type { QuoteView } from "@/server/data/market";
import { FlashPrice } from "./FlashPrice";
import { pct, price, signed, tone } from "./format";

const qty = (v: number) => (v >= 1e7 ? `${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `${(v / 1e5).toFixed(2)} L` : v.toLocaleString("en-IN"));

/** Selected instrument: live price, change, the day's range and Buy / Sell. */
export function InstrumentHeader({
  symbol,
  exchange,
  name,
  quote,
  onTrade,
}: {
  symbol: string;
  exchange: string;
  name: string;
  quote: QuoteView | null;
  onTrade?: (side: "BUY" | "SELL") => void;
}) {
  const stats: [string, string][] = quote
    ? [
        ["Open", price(quote.open)],
        ["High", price(quote.high)],
        ["Low", price(quote.low)],
        ["Prev close", price(quote.prevClose)],
        ["Volume", qty(quote.volume)],
      ]
    : [];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-xl font-semibold tracking-[-0.015em] text-ink">{symbol}</h2>
          <span className="rounded-md bg-slate-900/[0.05] px-1.5 py-0.5 text-[11px] font-semibold text-muted">{exchange}</span>
          {quote?.token && (
            <Link
              href={`${ROUTES.alerts}?x=${encodeURIComponent(quote.exchange)}&t=${encodeURIComponent(quote.token)}`}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-blue ring-1 ring-brand-blue/30 hover:bg-brand-blue/10"
              title="Set a price alert"
            >
              Alert
            </Link>
          )}
        </div>
        <div className="truncate text-[13px] text-muted">{name}</div>
      </div>
      <div className="tabular-nums">
        <div className={`text-[26px] font-semibold leading-8 tracking-[-0.02em] ${tone(quote?.change ?? 0)}`}><FlashPrice value={quote?.ltp} /></div>
        <div className={`text-[13px] font-medium ${tone(quote?.change ?? 0)}`}>
          {signed(quote?.change ?? 0)} ({pct(quote?.changePct ?? 0)})
        </div>
      </div>
      <dl className="hidden flex-1 gap-5 text-xs 2xl:flex">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {onTrade && (
        <div className="ml-auto flex gap-2 xl:hidden">
          <button type="button" onClick={() => onTrade("BUY")} className="h-10 rounded-full bg-emerald-500 px-6 text-sm font-semibold text-white shadow-button transition hover:bg-emerald-600 active:scale-[0.97]">Buy</button>
          <button type="button" onClick={() => onTrade("SELL")} className="h-10 rounded-full bg-red-500 px-6 text-sm font-semibold text-white shadow-button transition hover:bg-red-600 active:scale-[0.97]">Sell</button>
        </div>
      )}
    </div>
  );
}
