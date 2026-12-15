import Link from "next/link";

import { Badge, Card } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import type { ImportCoverage } from "@/server/data/importCoverage";

const short = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "None";

function dateCell(iso: string, expected: string) {
  const behind = !iso || iso < expected;
  return <span className={`whitespace-nowrap tabular-nums ${behind ? "font-semibold text-amber-600" : "text-ink"}`}>{short(iso)}</span>;
}

/**
 * What each member's Angel statements cover, what is still missing, and
 * where the Tally vouchers built from them stand (approval and posting are
 * on the Tally Sync screen).
 */
export function ImportCoveragePanel({ coverage }: { coverage: ImportCoverage }) {
  const { rows, expectedTo } = coverage;
  const complete = rows.filter((r) => r.todo.length === 0).length;
  const pending = rows.reduce((t, r) => t + (r.tally?.pending ?? 0), 0);
  return (
    <Card
      title="What is in, what is missing"
      description={`Statements should run to ${short(expectedTo)} (the last trading day whose statements Angel has). ${complete} of ${rows.length} accounts are complete. ${pending ? `${pending} Tally ${pending === 1 ? "voucher waits" : "vouchers wait"} for approval.` : ""}`}
      padded={false}
    >
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              <th className="px-5 py-2.5 text-left font-medium">Member</th>
              <th className="px-3 py-2.5 text-right font-medium">Ledger to</th>
              <th className="px-3 py-2.5 text-right font-medium">Tax P&amp;L to</th>
              <th className="px-3 py-2.5 text-right font-medium">Trade report to</th>
              <th className="px-3 py-2.5 text-right font-medium">Contract notes to</th>
              <th className="px-3 py-2.5 text-left font-medium">Tally</th>
              <th className="px-5 py-2.5 text-left font-medium">To upload</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.brokerAccountId} className="align-top">
                <td className="px-5 py-3">
                  <span className="block font-medium text-ink">{r.owner}</span>
                  <span className="text-xs text-muted">
                    {r.clientCode} · {r.liveLogin ? "live API" : "statement only"}
                  </span>
                </td>
                <td className="px-3 py-3 text-right">{dateCell(r.ledgerTo, expectedTo)}</td>
                <td className="px-3 py-3 text-right">{dateCell(r.taxPnlTo, expectedTo)}</td>
                <td className="px-3 py-3 text-right">{dateCell(r.tradeReportTo, expectedTo)}</td>
                <td className="px-3 py-3 text-right">{dateCell(r.contractNoteTo, r.tradeReportTo || expectedTo)}</td>
                <td className="px-3 py-3">
                  {r.tally ? (
                    <Link href={ROUTES.tallySync} className="block text-xs text-brand-blue">
                      {r.tally.company}
                      <span className="block text-muted">
                        {r.tally.pending} to approve · {r.tally.approved} to post{r.tally.failed ? ` · ${r.tally.failed} failed` : ""}
                        {r.tally.differences ? ` · ${r.tally.differences} differences` : ""}
                      </span>
                    </Link>
                  ) : (
                    <span className="text-xs text-muted">Not linked</span>
                  )}
                </td>
                <td className="px-5 py-3">
                  {r.todo.length === 0 ? (
                    <Badge tone="success" dot>
                      Complete
                    </Badge>
                  ) : (
                    <ul className="list-disc space-y-0.5 pl-4 text-xs text-ink">
                      {r.todo.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line lg:hidden">
        {rows.map((r) => (
          <li key={r.brokerAccountId} className="space-y-1.5 px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate font-semibold text-ink">
                {r.owner} <span className="text-xs font-normal text-muted">{r.clientCode}</span>
              </span>
              {r.todo.length === 0 ? <Badge tone="success" dot>Complete</Badge> : <Badge tone="warning" dot>{r.todo.length} to do</Badge>}
            </div>
            <p className="text-xs text-muted">
              Ledger {short(r.ledgerTo)} · Tax P&amp;L {short(r.taxPnlTo)} · Contract notes {short(r.contractNoteTo)}
              {r.tally ? ` · Tally ${r.tally.pending} to approve` : " · Tally not linked"}
            </p>
            {r.todo.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4 text-xs text-ink">
                {r.todo.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
