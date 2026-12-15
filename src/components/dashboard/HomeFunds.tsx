import Link from "next/link";

import { FundsBoard } from "@/components/funds/FundsBoard";
import { ROUTES } from "@/config/routes";
import { formatDate, formatINR } from "@/lib/format";
import type { FundsOverview } from "@/server/data/fundsBoard";

/**
 * Funds on Home: the Funds Register's per-account check (our register against
 * Angel's live funds, with one-tap "report deposit / withdrawal") and the
 * latest money moved in or out of Angel.
 */
export function HomeFunds({ funds }: { funds: FundsOverview }) {
  const recent = funds.fundTransfers.slice(0, 5);
  const pending = funds.fundTransfers.filter((t) => t.status === "reported").length;
  const toReport = funds.rows.filter((r) => r.state === "deposit" || r.state === "withdrawal").length;

  return (
    <div id="funds" className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <FundsBoard rows={funds.rows} accounts={funds.accounts} />

      <section className="min-w-0 rounded-xl3 bg-card p-5 shadow-card sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold text-ink">Pay-ins and payouts</h2>
          <Link href={ROUTES.fundsRegister} className="flex min-h-[44px] items-center text-[13px] font-medium text-brand-blue">Funds Register</Link>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-raised px-3.5 py-2.5">
            <p className="text-[11.5px] text-muted">To report</p>
            <p className={`fw-num text-[17px] font-semibold ${toReport ? "text-amber-500" : "text-ink"}`}>{toReport}</p>
          </div>
          <div className="rounded-2xl bg-raised px-3.5 py-2.5">
            <p className="text-[11.5px] text-muted">Awaiting Angel match</p>
            <p className="fw-num text-[17px] font-semibold text-ink">{pending}</p>
          </div>
        </div>
        {recent.length === 0 ? (
          <p className="py-4 text-sm text-muted">No deposits or withdrawals reported yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {recent.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-ink">{funds.accountName(t.brokerAccountId)}</span>
                  <span className="block truncate text-xs text-muted">
                    {formatDate(t.transferDate)} · {t.mode}
                    {t.status === "reported" ? " · awaiting match" : t.status === "mismatch" ? " · mismatch" : ""}
                  </span>
                </span>
                <span className={`fw-num shrink-0 text-[14px] font-semibold ${t.direction === "pay_in" ? "text-up" : "text-ink"}`}>
                  {t.direction === "pay_in" ? "+" : "−"}
                  {formatINR(t.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
