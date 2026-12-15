import type { Metadata } from "next";

import { Badge, Card, DataTable, MetricCard, PageHeader, type BadgeTone, type DataTableColumn } from "@/components/ui";
import { Icon } from "@/components/icons";
import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { listLinkedTallyCompanies, listTallyChecks, listTallyPostings } from "@/server/data/tally";
import type { TallyCheckRow, TallyLinkedCompany, TallyPostingRow, TallyPostingStatus } from "@/types/tally";
import { approveAllPostings, approvePosting, rejectPosting, saveTallyLink, setAutoPost } from "./actions";

export const metadata: Metadata = { title: "Tally Sync" };

const POSTING: Record<TallyPostingStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Awaiting approval", tone: "warning" },
  approved: { label: "Approved, posting", tone: "info" },
  posted: { label: "Posted", tone: "success" },
  in_tally: { label: "Already in Tally", tone: "neutral" },
  failed: { label: "Tally refused", tone: "danger" },
  rejected: { label: "Rejected", tone: "neutral" },
};

const CHECK: Record<TallyCheckRow["status"], { label: string; tone: BadgeTone }> = {
  matched: { label: "Matched", tone: "success" },
  difference: { label: "Difference", tone: "danger" },
  waiting: { label: "Waiting for Angel", tone: "warning" },
};

const AREA: Record<TallyCheckRow["area"], string> = {
  TRADE_DAY: "Trades",
  CHARGE: "Charges",
  FUNDS: "Funds",
  HOLDING: "Holding",
  BALANCE: "Balance",
  PNL: "P&L",
};

const KIND: Record<TallyPostingRow["kind"], string> = {
  trades: "Trades",
  charges: "DP / AMC charges",
  funds_in: "Funds added",
  funds_out: "Funds withdrawn",
  bonus: "Bonus",
  split: "Split",
};

/** Broker balance: positive = Angel owes the client (Dr in Tally). */
const drcr = (n: number | null) => (n === null ? "—" : `${formatINR(Math.abs(n))} ${n >= 0 ? "Dr" : "Cr"}`);
const signed = (n: number | null) => (n === null ? "—" : formatINR(n));
const qty = (n: number | null) => (n === null ? "—" : formatNumber(n));

function money(c: TallyCheckRow, n: number | null) {
  return c.area === "HOLDING" ? qty(n) : signed(n);
}

const checkColumns: DataTableColumn<TallyCheckRow>[] = [
  { key: "checkDate", header: "Date", render: (_, c) => (c.checkDate ? formatDate(c.checkDate) : "—") },
  { key: "area", header: "Area", render: (_, c) => <Badge tone="neutral">{AREA[c.area]}</Badge> },
  { key: "label", header: "Item", render: (_, c) => <span className="font-medium text-ink">{c.label}</span> },
  { key: "angelValue", header: "Angel", align: "right", render: (_, c) => <span className="tabular-nums">{money(c, c.angelValue)}</span> },
  { key: "tallyValue", header: "Tally", align: "right", render: (_, c) => <span className="tabular-nums">{money(c, c.tallyValue)}</span> },
  { key: "difference", header: "Difference", align: "right", render: (_, c) => <span className="tabular-nums">{money(c, c.difference)}</span> },
  { key: "status", header: "Status", render: (_, c) => <Badge tone={CHECK[c.status].tone} dot>{CHECK[c.status].label}</Badge> },
  { key: "reason", header: "Why", render: (_, c) => <span className="text-muted">{c.reason || "—"}</span> },
];

function postingColumns(canAct: boolean): DataTableColumn<TallyPostingRow>[] {
  return [
    { key: "voucherDate", header: "Date", render: (_, p) => formatDate(p.voucherDate) },
    {
      key: "kind",
      header: "Voucher",
      render: (_, p) => (
        <div className="space-y-0.5">
          <div className="font-medium text-ink">{p.voucherType} · {KIND[p.kind]}</div>
          <div className="text-xs text-muted">{p.source}{p.estimated ? " · charges estimated" : ""}</div>
        </div>
      ),
    },
    {
      key: "lines",
      header: "Lines",
      render: (_, p) =>
        p.lines.length ? (
          <ul className="space-y-0.5 text-xs">
            {p.lines.map((l) => (
              <li key={`${l.item}-${l.side}`} className="tabular-nums">
                <span className={l.side === "BUY" || l.side === "IN" ? "text-ink" : "text-muted"}>{l.side === "BUY" ? "Dr" : l.side === "SELL" ? "Cr" : l.side === "IN" ? "In" : "Out"}</span>{" "}
                {l.item} · {formatNumber(l.quantity)} = {formatINR(l.amount)}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    { key: "amount", header: "Angel ledger", align: "right", render: (_, p) => <span className="tabular-nums">{p.kind === "bonus" || p.kind === "split" ? "—" : drcr(p.amount)}</span> },
    {
      key: "status",
      header: "Status",
      render: (_, p) => (
        <div className="space-y-0.5">
          <Badge tone={POSTING[p.status].tone} dot>{POSTING[p.status].label}</Badge>
          {p.tallyVoucher ? <div className="text-xs text-muted">{p.tallyVoucher}</div> : null}
          {p.error ? <div className="text-xs text-red-600">{p.error}</div> : null}
        </div>
      ),
    },
    {
      key: "id",
      header: "",
      render: (_, p) =>
        canAct && (p.status === "pending" || p.status === "failed" || p.status === "approved") ? (
          <div className="flex gap-3">
            {p.status !== "approved" ? (
              <form action={approvePosting}>
                <input type="hidden" name="id" value={p.id} />
                <button type="submit" className="text-xs font-medium text-brand-blue hover:underline">Approve</button>
              </form>
            ) : null}
            <form action={rejectPosting}>
              <input type="hidden" name="id" value={p.id} />
              <button type="submit" className="text-xs font-medium text-red-600 hover:underline">Reject</button>
            </form>
          </div>
        ) : null,
    },
  ];
}

function CompanyCard({ c, pending, diffs, balanceCheck }: { c: TallyLinkedCompany; pending: number; diffs: number; balanceCheck?: TallyCheckRow }) {
  const balanceGap = c.angelBalance !== null && c.brokerBalanceOnAngelDate !== null ? c.brokerBalanceOnAngelDate - c.angelBalance : null;
  return (
    <Card
      title={c.companyName}
      description={`Angel ${c.clientCode} · ${c.ownerName} · last checked ${c.lastSyncedAt ? formatDateTime(c.lastSyncedAt) : "never"}`}
      action={<Badge tone={c.tallyOnline ? "success" : "warning"} dot>{c.tallyOnline ? "Tally open" : "Tally not open"}</Badge>}
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <div className="text-xs text-muted">Angel ledger {c.angelBalanceDate ? `on ${formatDate(c.angelBalanceDate)}` : ""}</div>
          <div className="text-lg font-semibold tabular-nums text-ink">{drcr(c.angelBalance)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Tally {c.brokerLedger} on that date</div>
          <div className="text-lg font-semibold tabular-nums text-ink">{drcr(c.brokerBalanceOnAngelDate)}</div>
          {balanceGap !== null ? (
            <div className={`text-xs ${balanceCheck?.status === "matched" ? "text-emerald-600" : balanceCheck?.status === "waiting" ? "text-amber-600" : "text-red-600"}`}>
              {balanceCheck?.status === "matched" ? "Matched" : `Difference ${formatINR(balanceGap)}`}
              {balanceCheck && balanceCheck.status !== "matched" && balanceCheck.reason ? <span className="block text-muted">{balanceCheck.reason}</span> : null}
            </div>
          ) : null}
        </div>
        <div>
          <div className="text-xs text-muted">Tally balance today</div>
          <div className="text-lg font-semibold tabular-nums text-ink">{drcr(c.brokerBalance)}</div>
        </div>
        <div>
          <div className="text-xs text-muted">Open items</div>
          <div className="text-lg font-semibold tabular-nums text-ink">{pending} to post · {diffs} differences</div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <form action={setAutoPost} className="flex items-center gap-2">
          <input type="hidden" name="companyId" value={c.id} />
          <input type="hidden" name="on" value={c.autoPost ? "0" : "1"} />
          <span className="text-sm text-muted">Automatic posting is <b className="text-ink">{c.autoPost ? "on" : "off"}</b></span>
          <button type="submit" className="rounded-full bg-raised px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-brand-blue hover:text-white">
            {c.autoPost ? "Turn off" : "Turn on"}
          </button>
        </form>
        {pending ? (
          <form action={approveAllPostings}>
            <input type="hidden" name="companyId" value={c.id} />
            <button type="submit" className="rounded-full bg-brand-blue px-3 py-1.5 text-[13px] font-medium text-white">Approve all {pending}</button>
          </form>
        ) : null}
        <span className="text-xs text-muted">Bonus and split entries always wait for approval. Tally is checked every 10 minutes while it is open.</span>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium text-brand-blue">Ledgers used</summary>
        <form action={saveTallyLink} className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <input type="hidden" name="companyId" value={c.id} />
          {[
            ["brokerLedger", "Broker ledger", c.brokerLedger],
            ["investmentLedger", "Investment ledger", c.investmentLedger],
            ["chargesLedger", "Charges ledger", c.chargesLedger],
            ["bankLedger", "Ledger for fund moves", c.bankLedger],
          ].map(([name, label, value]) => (
            <label key={name} className="text-xs text-muted">
              {label}
              <input name={name} defaultValue={value} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink" />
            </label>
          ))}
          <label className="text-xs text-muted">
            Post from
            <input name="postFrom" type="date" defaultValue={c.postFrom} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink" />
          </label>
          <div className="sm:col-span-2 xl:col-span-5">
            <button type="submit" className="rounded-full bg-raised px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-brand-blue hover:text-white">Save</button>
          </div>
        </form>
      </details>
    </Card>
  );
}

export default async function TallySyncPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const [companies, postings, checks] = await Promise.all([listLinkedTallyCompanies(), listTallyPostings(), listTallyChecks()]);
  const open = postings.filter((p) => p.status === "pending" || p.status === "approved" || p.status === "failed");
  const history = postings.filter((p) => p.status === "posted" || p.status === "rejected");
  const diffs = checks.filter((c) => c.status === "difference");
  const pnl = checks.filter((c) => c.area === "PNL");
  const waiting = checks.filter((c) => c.status === "waiting" && c.area !== "PNL");
  const holdings = checks.filter((c) => c.area === "HOLDING");
  const holdingsMatched = holdings.filter((c) => c.status === "matched").length;
  const days = checks.filter((c) => c.area === "TRADE_DAY");
  const daysMatched = days.filter((c) => c.status === "matched").length;
  const showAll = sp.show === "all";
  const chip = (active: boolean) => `rounded-full px-3 py-1.5 text-[13px] font-medium transition ${active ? "bg-brand-blue text-white" : "bg-raised text-muted hover:text-ink"}`;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Operations"
        title="Tally Sync"
        description="Every Angel trade, charge, fund movement, bonus and split is posted to Tally in your own voucher pattern, and Tally is matched with Angel: trade days, broker ledger balance and holdings."
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard label="To post" value={formatNumber(open.length)} sublabel="Vouchers waiting for Tally" tone={open.length ? "warning" : "positive"} icon={<Icon name="sync" size={18} />} />
        <MetricCard label="Differences" value={formatNumber(diffs.length)} sublabel={`${waiting.length} waiting for Angel data`} tone={diffs.length ? "negative" : "positive"} icon={<Icon name="alert" size={18} />} />
        <MetricCard label="Trade days matched" value={`${formatNumber(daysMatched)} / ${formatNumber(days.length)}`} sublabel="This financial year" tone="default" icon={<Icon name="check" size={18} />} />
        <MetricCard label="Holdings matched" value={`${formatNumber(holdingsMatched)} / ${formatNumber(holdings.length)}`} sublabel="Angel demat vs Tally stock" tone={holdings.length && holdingsMatched === holdings.length ? "positive" : "warning"} icon={<Icon name="tally" size={18} />} />
      </div>

      {companies.length === 0 ? (
        <Card title="No Tally company linked yet" description="The engine links a Tally company to its Angel account on its first run once Tally is open on the office PC." >
          <p className="text-sm text-muted">Nothing to show yet.</p>
        </Card>
      ) : (
        companies.map((c) => (
          <CompanyCard
            key={c.id}
            c={c}
            pending={open.filter((p) => p.tallyCompanyId === c.id && p.status === "pending" && p.kind !== "bonus" && p.kind !== "split").length}
            diffs={diffs.filter((d) => d.tallyCompanyId === c.id).length}
            balanceCheck={checks.find((k) => k.tallyCompanyId === c.id && k.area === "BALANCE")}
          />
        ))
      )}

      <Card title="Vouchers to post" description="Approve to post on the next run, or turn on automatic posting above." padded={false}>
        <DataTable columns={postingColumns(true)} rows={open} emptyMessage="Nothing waiting. Tally has every Angel entry so far." />
      </Card>

      <Card
        title="Angel against Tally"
        description={showAll ? "Every check of this financial year." : "Differences and items waiting for Angel's statements."}
        action={
          <div className="flex gap-2">
            <a href="/tally-sync" className={chip(!showAll)}>Open items</a>
            <a href="/tally-sync?show=all" className={chip(showAll)}>All checks</a>
          </div>
        }
        padded={false}
      >
        <DataTable columns={checkColumns} rows={showAll ? checks.filter((c) => c.area !== "PNL") : [...diffs, ...waiting]} emptyMessage="Everything matches." />
      </Card>

      {pnl.length ? (
        <Card title={`Profit and loss for the year, as on ${pnl[0].checkDate ? formatDate(pnl[0].checkDate) : "the latest statement"}`} description="Realised gains from Angel's tax P&L statement, after brokerage and charges.">
          <div className="grid gap-4 sm:grid-cols-3">
            {pnl.map((p) => (
              <div key={p.id}>
                <div className="text-xs text-muted">{p.label}</div>
                <div className="text-lg font-semibold tabular-nums text-ink">{formatINR(p.angelValue ?? 0)}</div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">{pnl[0].reason}</p>
        </Card>
      ) : null}

      <Card title="Holdings: Angel demat against Tally stock" description={`Quantity per scrip: Angel${holdings[0]?.checkDate ? ` as on ${formatDate(holdings[0].checkDate)}` : ""} against Tally's stock items today.`} padded={false}>
        <DataTable columns={checkColumns.filter((col) => col.key !== "checkDate" && col.key !== "area")} rows={holdings} emptyMessage="Holdings appear after the first run with Tally open." />
      </Card>

      <Card title="Posted by Family Wealth OS" description="The latest vouchers this system posted to Tally." padded={false}>
        <DataTable columns={postingColumns(false)} rows={history} emptyMessage="Nothing posted yet." />
      </Card>
    </div>
  );
}
