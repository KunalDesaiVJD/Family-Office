import type { QuoteView } from "@/server/data/market";
import { pct, price, signed, tone } from "./format";

/** Nifty, Bank Nifty and Sensex, live. */
export function IndexTicker({ indices, onSelect }: { indices: QuoteView[]; onSelect: (q: QuoteView) => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      {indices.map((q) => (
        <button
          key={q.key}
          type="button"
          onClick={() => onSelect(q)}
          className="min-w-44 flex-1 rounded-2xl border border-line bg-white px-4 py-3 text-left shadow-sm transition hover:border-brand-blue/40"
        >
          <div className="text-xs font-medium uppercase tracking-wide text-muted">{q.symbol}</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-lg font-semibold text-ink">{price(q.ltp)}</span>
            <span className={`text-xs font-medium ${tone(q.change)}`}>
              {signed(q.change)} ({pct(q.changePct)})
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
