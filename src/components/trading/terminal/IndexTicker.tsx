import type { QuoteView } from "@/server/data/market";
import { pct, signed, tone } from "./format";
import { FlashPrice } from "./FlashPrice";

/**
 * Nifty, Bank Nifty and Sensex, live. On phones the three sit side by side in
 * one row (price and % only) so none is cut off at the screen edge; wider
 * screens show the points change too.
 */
export function IndexTicker({ indices, onSelect }: { indices: QuoteView[]; onSelect: (q: QuoteView) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
      {indices.map((q) => (
        <button
          key={q.key}
          type="button"
          onClick={() => onSelect(q)}
          className="min-h-[44px] min-w-0 rounded-xl bg-card px-2.5 py-2 text-left shadow-card transition hover:ring-1 hover:ring-brand-blue/30 sm:rounded-2xl sm:px-4 sm:py-2.5"
        >
          <div className="truncate text-[10.5px] font-medium uppercase tracking-wide text-muted sm:text-[12px] sm:normal-case sm:tracking-normal">{q.symbol}</div>
          {(q.ltp ?? 0) > 0 ? (
            <div className="mt-0.5 flex flex-col tabular-nums sm:mt-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
              <FlashPrice value={q.ltp} className="-ml-1 whitespace-nowrap text-[14px] font-semibold text-ink sm:text-[17px]" />
              <span className={`whitespace-nowrap text-[11px] font-medium sm:text-xs ${tone(q.change)}`}>
                <span className="hidden sm:inline">{signed(q.change)} (</span>
                {pct(q.changePct)}
                <span className="hidden sm:inline">)</span>
              </span>
            </div>
          ) : (
            <div className="mt-1 text-[11px] text-muted sm:text-[13px]">Waiting for feed</div>
          )}
        </button>
      ))}
    </div>
  );
}
