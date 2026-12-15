import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Icon } from "@/components/icons";
import { LedgerFilters } from "@/components/ledger/LedgerFilters";
import { Button, Card, EmptyState, PageHeader } from "@/components/ui";
import { ROUTES } from "@/config/routes";
import { formatDate, formatNumber } from "@/lib/format";
import { LEDGER_TYPE_LABEL, amount, drCr, type LedgerEntryType } from "@/lib/ledger/statement";
import { requireSession } from "@/server/auth/session";
import { getStatementPage } from "@/server/data/ledgerStatement";

export const metadata: Metadata = { title: "Ledger" };

const PAGE_SIZE = 50;

type Search = { a?: string; book?: string; from?: string; to?: string; type?: string; q?: string; page?: string };

const TYPE_TONE: Record<LedgerEntryType, string> = {
  TRADES: "bg-blue-500/10 text-blue-600 dark:text-blue-300",
  FUNDS_IN: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  PAYOUT: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  CHARGES: "bg-slate-500/10 text-muted",
  DIVIDEND: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  CORPORATE: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  OTHER: "bg-slate-500/10 text-muted",
};

const SHORT: Record<LedgerEntryType, string> = {
  TRADES: "Trades",
  FUNDS_IN: "Funds in",
  PAYOUT: "Payout",
  CHARGES: "Charges",
  DIVIDEND: "Dividend",
  CORPORATE: "Corporate",
  OTHER: "Other",
};

function balanceTone(n: number) {
  return n < 0 ? "text-down" : "text-ink";
}

export default async function LedgerPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireSession();
  const sp = await searchParams;
  const type = sp.type && sp.type in LEDGER_TYPE_LABEL ? (sp.type as LedgerEntryType) : "";
  const data = await getStatementPage({ accountId: sp.a, book: sp.book, from: sp.from, to: sp.to, type, query: sp.q });
  const { accounts, account, statement: s, book } = data;

  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { a: account?.id, book, from: s?.from, to: s?.to, type: type || undefined, q: sp.q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    return `?${p.toString()}`;
  };

  const pages = s ? Math.max(1, Math.ceil(s.rows.length / PAGE_SIZE)) : 1;
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const rows = s ? s.rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : [];
  const filtered = Boolean(type || sp.q);
  // The period may run past Angel's latest statement: say where the balance stands.
  const lastShown = account?.lastEntry && s && account.lastEntry < s.to ? account.lastEntry : null;
  const exportHref = account && s ? `${ROUTES.ledger}/export${qs({ page: undefined })}` : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Broker Hub"
        title="Ledger"
        description="Each Angel account's statement, as Angel prints it: opening balance, every debit and credit, running balance and closing balance. Cr means Angel holds the money; Dr means it is owed to Angel."
        actions={
          exportHref ? (
            <Button variant="outline" href={exportHref} download leftIcon={<Icon name="download" size={16} />}>
              Download Excel
            </Button>
          ) : undefined
        }
      />

      {/* Account chips: each shows its closing balance; the chosen one is outlined. */}
      <div className="fw-strip -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:px-0 lg:grid-cols-4">
        {accounts.map((a) => {
          const has = a.books.length > 0;
          const bal = a.closing.Combined ?? a.closing[a.books[0]];
          const on = a.id === account?.id;
          const body = (
            <>
              <span className="block truncate text-[13px] text-muted">{a.name} · {a.clientCode}</span>
              <span className={`mt-1 block text-[17px] font-semibold tabular-nums ${has ? balanceTone(bal) : "text-muted"}`}>
                {has ? `₹${drCr(bal)}` : "No ledger imported"}
              </span>
              <span className="mt-0.5 block text-xs text-muted">{a.lastEntry ? `Last entry ${formatDate(a.lastEntry)}` : "Waiting for Angel's statement"}</span>
            </>
          );
          const cls = `block min-w-[15rem] rounded-xl2 bg-card px-4 py-3.5 shadow-card transition-colors sm:min-w-0 ${on ? "ring-2 ring-brand-blue" : has ? "hover:bg-raised" : "opacity-70"}`;
          return has ? (
            <Link key={a.id} href={`?a=${a.id}`} className={cls} aria-current={on ? "true" : undefined} scroll={false}>
              {body}
            </Link>
          ) : (
            <div key={a.id} className={cls}>{body}</div>
          );
        })}
      </div>

      {!account || !s ? (
        <EmptyState
          title="No Angel ledger imported yet"
          description="The office PC imports each member's combined ledger PDF from their Angel Reports folder. Once one arrives, the statement appears here."
          action={<Button href={ROUTES.taxImports}>See imports</Button>}
        />
      ) : (
        <>
          <Suspense>
            <LedgerFilters from={s.from} to={s.to} type={type} query={sp.q ?? ""} anchor={account.lastEntry ?? s.to} books={account.books} book={book} />
          </Suspense>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["Opening balance", `₹${drCr(s.opening)}`, formatDate(s.from), balanceTone(s.opening)],
              ["Debits", `₹${amount(s.totalDebit) || "0.00"}`, "Bills, payouts, charges", "text-ink"],
              ["Credits", `₹${amount(s.totalCredit) || "0.00"}`, "Funds in, sale proceeds, dividends", "text-up"],
              ["Closing balance", `₹${drCr(s.closing)}`, lastShown ? `as of ${formatDate(lastShown)}` : formatDate(s.to), balanceTone(s.closing)],
            ].map(([k, v, sub, cls]) => (
              <div key={k} className="rounded-xl2 bg-card px-4 py-3.5 shadow-card">
                <div className="text-xs text-muted">{k}</div>
                <div className={`mt-1 text-[17px] font-semibold tabular-nums ${cls}`}>{v}</div>
                <div className="mt-0.5 text-xs text-muted">{sub}</div>
              </div>
            ))}
          </div>

          {s.breaks > 0 && (
            <p role="note" className="rounded-xl2 border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700 dark:text-amber-300">
              {s.breaks} {s.breaks === 1 ? "entry's balance does" : "entries' balances do"} not follow from the entry above. A statement for some dates is probably missing; the office PC fills the gap when Angel&apos;s statement for those dates is imported.
            </p>
          )}

          <Card padded={false}>
            {/* Desktop and tablet: the statement as a ledger table. */}
            <div className="hidden md:block">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-[1] bg-card">
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="w-[7.5rem] px-5 py-3 font-medium">Date</th>
                    <th className="px-3 py-3 font-medium">Particulars</th>
                    <th className="w-[9.5rem] px-3 py-3 text-right font-medium">Debit</th>
                    <th className="w-[9.5rem] px-3 py-3 text-right font-medium">Credit</th>
                    <th className="w-[11rem] px-5 py-3 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {page === 1 && !filtered && (
                    <tr className="border-b border-line bg-raised/60">
                      <td className="px-5 py-2.5 text-muted">{formatDate(s.from)}</td>
                      <td className="px-3 py-2.5 font-semibold text-ink">Opening balance</td>
                      <td />
                      <td />
                      <td className={`px-5 py-2.5 text-right font-semibold ${balanceTone(s.opening)}`}>{drCr(s.opening)}</td>
                    </tr>
                  )}
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-line/70 hover:bg-raised/50">
                      <td className="whitespace-nowrap px-5 py-2.5 text-muted">{formatDate(r.date)}</td>
                      <td className="px-3 py-2.5">
                        <span className="text-ink">{r.description}</span>
                        <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${TYPE_TONE[r.type]}`}>{SHORT[r.type]}</span>
                          {r.exchange && <span className="text-[11px] uppercase text-muted">{r.exchange}</span>}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-ink">{amount(r.debit)}</td>
                      <td className="px-3 py-2.5 text-right text-up">{amount(r.credit)}</td>
                      <td className={`whitespace-nowrap px-5 py-2.5 text-right ${balanceTone(r.balance)}`}>{drCr(r.balance)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-5 py-12 text-center text-muted">
                        {filtered ? "No entries match the filter in this period." : "No entries in this period."}
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="tabular-nums">
                  <tr className="border-t-2 border-line bg-raised/60 font-semibold">
                    <td className="px-5 py-3 text-muted">{formatDate(lastShown ?? s.to)}</td>
                    <td className="px-3 py-3 text-ink">Period total · closing balance</td>
                    <td className="px-3 py-3 text-right text-ink">{amount(s.totalDebit) || "0.00"}</td>
                    <td className="px-3 py-3 text-right text-up">{amount(s.totalCredit) || "0.00"}</td>
                    <td className={`whitespace-nowrap px-5 py-3 text-right ${balanceTone(s.closing)}`}>{drCr(s.closing)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Phone: one line per entry, amount on the right, balance below it. */}
            <ul className="divide-y divide-line md:hidden">
              {rows.map((r) => (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-[15px] font-medium leading-snug text-ink">{r.description}</span>
                    <span className={`shrink-0 text-[15px] font-semibold tabular-nums ${r.credit ? "text-up" : "text-ink"}`}>
                      {r.credit ? `+${amount(r.credit)}` : `−${amount(r.debit)}`}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 text-xs text-muted">
                    <span>
                      {formatDate(r.date)} · {SHORT[r.type]}
                    </span>
                    <span className="tabular-nums">{drCr(r.balance)}</span>
                  </div>
                </li>
              ))}
              {rows.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">No entries in this period.</li>}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-muted">
              <span>
                {s.rows.length === 0
                  ? "0 entries"
                  : `${formatNumber((page - 1) * PAGE_SIZE + 1)}–${formatNumber(Math.min(page * PAGE_SIZE, s.rows.length))} of ${formatNumber(s.rows.length)} ${filtered ? `matching (${formatNumber(s.periodCount)} in period)` : "entries"}`}
              </span>
              {pages > 1 && (
                <nav className="flex items-center gap-1" aria-label="Pages">
                  {page > 1 && <Link className="rounded-full px-3 py-1.5 hover:bg-raised" href={qs({ page: String(page - 1) })} scroll={false}>‹ Previous</Link>}
                  <span className="px-2">Page {page} of {pages}</span>
                  {page < pages && <Link className="rounded-full px-3 py-1.5 hover:bg-raised" href={qs({ page: String(page + 1) })} scroll={false}>Next ›</Link>}
                </nav>
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
