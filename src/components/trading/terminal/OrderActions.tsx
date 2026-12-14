"use client";

import { approveOrder, cancelOrder, rejectOrder } from "@/app/(app)/broker-hub/trade/actions";
import type { TradeOrderRow } from "@/server/data/trading";

const btn = "h-8 rounded-xl px-3 text-xs font-semibold";

/** Approve / decline / withdraw / cancel buttons for one order. */
export function OrderActions({ row, userId }: { row: TradeOrderRow; userId: string }) {
  const id = <input type="hidden" name="orderId" value={row.id} />;
  if (row.status === "PENDING_APPROVAL") {
    const own = row.createdById === userId;
    return (
      <div className="flex justify-end gap-2">
        {!own && !row.approverIds.includes(userId) && (
          <form action={approveOrder}>
            {id}
            <button type="submit" className={`${btn} bg-brand-blue text-white hover:bg-brand-royal`}>Approve</button>
          </form>
        )}
        <form action={rejectOrder}>
          {id}
          <button type="submit" className={`${btn} border border-line bg-white text-ink hover:bg-slate-50`}>{own ? "Withdraw" : "Decline"}</button>
        </form>
      </div>
    );
  }
  if ((row.status === "QUEUED" || row.status === "PLACED" || row.status === "PARTIALLY_FILLED") && !row.cancelRequested) {
    return (
      <form action={cancelOrder} className="flex justify-end">
        {id}
        <button type="submit" className={`${btn} border border-line bg-white text-ink hover:bg-slate-50`}>Cancel</button>
      </form>
    );
  }
  return null;
}
