import type { QuoteView } from "@/server/data/market";
import { pct, price, signed, tone } from "./format";
import { FlashPrice } from "./FlashPrice";

/** Nifty, Bank Nifty and Sensex, live. */
export function IndexTicker({ indices, onSelect }: { indices: QuoteView[]; onSelect: (q: QuoteView) => void }) {
  return (
    <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0">
      {indices.map((q) => (
        <button
          key={q.key}
          type="button"
          onClick={() => onSelect(q)}
          className="min-w-[10.5rem] shrink-0 rounded-2xl bg-card px-4 py-2.5 text-left shadow-card transition hover:ring-1 hover:ring-brand-blue/30 lg:flex-1"
        >
          <div className="text-[12px] font-medium text-muted">{q.symbol}</div>
          {(q.ltp ?? 0) > 0 ? (
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <FlashPrice value={q.ltp} className="-ml-1 text-[17px] font-semibold text-ink" />
              <span className={`text-xs font-medium ${tone(q.change)}`}>
                {signed(q.change)} ({pct(q.changePct)})
              </span>
            </div>
          ) : (
            <div className="mt-1.5 text-[13px] text-muted">Waiting for the feed</div>
          )}
        </button>
      ))}
    </div>
  );
}
