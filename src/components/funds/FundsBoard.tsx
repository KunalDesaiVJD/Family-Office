"use client";

import { useCallback, useState } from "react";

import { Button, SidePanel } from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatINR } from "@/lib/format";
import { FundTransferForm, type FundAccountOption, type FundFormDefaults } from "./FundTransferForm";

export interface FundsBoardRow {
  id: string;
  label: string;
  books: number;
  angel: number | null;
  /** "ok" | "deposit" | "withdrawal" | "unknown" | "short" */
  state: "ok" | "deposit" | "withdrawal" | "unknown" | "short";
  text: string;
  /** Angel ledger balance from the latest statement, for accounts without a live API login. */
  statement?: { cash: number; asOf: string } | null;
}

const shortDate = (isoDay: string) =>
  new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Angel's figure: live funds, else the statement's ledger balance with its date. */
function angelText(r: FundsBoardRow): string {
  if (r.angel !== null) return formatINR(r.angel);
  if (r.statement) return `${formatINR(r.statement.cash)} (ledger, ${shortDate(r.statement.asOf)})`;
  return "–";
}

const CHIP: Record<FundsBoardRow["state"], string> = {
  ok: "bg-up/15 text-up",
  deposit: "bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300",
  withdrawal: "bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300",
  unknown: "bg-raised text-muted",
  short: "bg-down/15 text-down",
};

/**
 * Funds check per account. The status chip is the button: it opens the
 * report panel with the account, type and difference already filled in.
 */
export function FundsBoard({ rows, accounts }: { rows: FundsBoardRow[]; accounts: FundAccountOption[] }) {
  const [panel, setPanel] = useState<FundFormDefaults | null>(null);
  const close = useCallback(() => setPanel(null), []);

  const chip = (r: FundsBoardRow) => {
    const diff = r.angel === null ? 0 : r.angel - r.books;
    const label =
      r.state === "ok" ? "Matched" : r.state === "deposit" ? `Report deposit ${formatINR(Math.abs(diff))}` : r.state === "withdrawal" ? `Report withdrawal ${formatINR(Math.abs(diff))}` : r.state === "short" ? "Angel short of funds" : r.statement ? `As on ${shortDate(r.statement.asOf)} (statement)` : "Angel not synced";
    const actionable = r.state === "deposit" || r.state === "withdrawal";
    return actionable ? (
      <button
        type="button"
        onClick={() => setPanel({ account: r.id, direction: r.state === "deposit" ? "PAY_IN" : "PAY_OUT", amount: Math.abs(diff) })}
        className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition ${CHIP[r.state]}`}
        title={r.text}
      >
        {label}
      </button>
    ) : (
      <span className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${CHIP[r.state]}`} title={r.text}>
        {label}
      </span>
    );
  };

  return (
    <section className="rounded-xl3 bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Funds check by account</h2>
          <p className="text-sm text-muted">Our books against Angel&apos;s live funds. Orders are blocked only when Angel itself lacks the money.</p>
        </div>
        <Button variant="primary" size="md" onClick={() => setPanel({})} leftIcon={<Icon name="plus" size={16} />} disabled={accounts.length === 0}>
          Report a deposit or withdrawal
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 py-6 text-sm text-muted">No Angel accounts added yet.</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  <th className="px-6 py-2.5 text-left font-medium">Account</th>
                  <th className="px-4 py-2.5 text-right font-medium">Per our books</th>
                  <th className="px-4 py-2.5 text-right font-medium">Per Angel</th>
                  <th className="px-4 py-2.5 text-right font-medium">Difference</th>
                  <th className="px-6 py-2.5 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const diff = r.angel === null ? null : r.angel - r.books;
                  return (
                    <tr key={r.id}>
                      <td className="px-6 py-3 font-medium text-ink">{r.label}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink">{formatINR(r.books)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink">{angelText(r)}</td>
                      <td className={`px-4 py-3 text-right tabular-nums ${diff ? "font-semibold text-ink" : "text-muted"}`}>{diff === null ? "–" : formatINR(diff)}</td>
                      <td className="px-6 py-3 text-right">{chip(r)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-line md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="space-y-2 px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate font-semibold text-ink">{r.label}</span>
                  {chip(r)}
                </div>
                <div className="flex justify-between text-xs tabular-nums text-muted">
                  <span>Books {formatINR(r.books)}</span>
                  <span>Angel {angelText(r)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <SidePanel
        open={panel !== null}
        onClose={close}
        title="Report a deposit or withdrawal"
        description="Money you added to, or took out of, an Angel account. Angel's quarterly settlements count as withdrawals."
      >
        {panel && <FundTransferForm key={JSON.stringify(panel)} accounts={accounts} defaults={panel} onSaved={close} stacked />}
      </SidePanel>
    </section>
  );
}
