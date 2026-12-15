import type { Metadata } from "next";

import { Badge, Button, Card, DataTable, PageHeader } from "@/components/ui";
import { FundsBoard, type FundsBoardRow } from "@/components/funds/FundsBoard";
import { ROUTES } from "@/config/routes";
import { deleteFundTransfer } from "./actions";
import type { BadgeTone, DataTableColumn } from "@/components/ui";
import { listBrokerAccounts } from "@/server/data/brokers";
import { getFundsPositions, listFundTransfers } from "@/server/data/funds";
import { checkFunds } from "@/lib/funds/fundsCheck";
import { formatDate, formatINR } from "@/lib/format";
import type { FundTransfer, FundTransferStatus } from "@/types/funds";

export const metadata: Metadata = { title: "Funds Register" };


const STATUS: Record<FundTransferStatus, { label: string; tone: BadgeTone }> = {
  reported: { label: "Reported", tone: "warning" },
  confirmed: { label: "Matched with Angel", tone: "success" },
  mismatch: { label: "Mismatch", tone: "danger" },
};

const transferColumns = (accountName: (id: string) => string): DataTableColumn<FundTransfer>[] => [
  {
    key: "transferDate",
    header: "Date",
    render: (_, t) => (
      <a
        href={`${ROUTES.ledger}?a=${t.brokerAccountId}&from=${t.transferDate.slice(0, 10)}&to=${t.transferDate.slice(0, 10)}`}
        className="font-medium text-ink underline-offset-4 hover:text-brand-blue hover:underline"
        title="Open the Angel ledger for this date"
      >
        {formatDate(t.transferDate)}
      </a>
    ),
  },
  { key: "brokerAccountId", header: "Account", render: (_, t) => accountName(t.brokerAccountId) },
  {
    key: "direction",
    header: "Type",
    render: (_, t) => <Badge tone={t.direction === "pay_in" ? "info" : "neutral"}>{t.direction === "pay_in" ? "Added to Angel" : "Withdrawn from Angel"}</Badge>,
  },
  { key: "amount", header: "Amount", align: "right", render: (_, t) => formatINR(t.amount) },
  { key: "mode", header: "Mode" },
  { key: "reference", header: "Reference", render: (_, t) => t.reference ?? "—" },
  { key: "reportedBy", header: "Reported by" },
  { key: "status", header: "Status", render: (_, t) => <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge> },
  {
    key: "id",
    header: "",
    render: (_, t) =>
      t.status === "reported" ? (
        <form action={deleteFundTransfer}>
          <input type="hidden" name="id" value={t.id} />
          <button type="submit" className="text-xs font-medium text-red-600 hover:underline">Remove</button>
        </form>
      ) : null,
  },
];

export default async function FundsRegisterPage({ searchParams }: { searchParams: Promise<{ a?: string; m?: string }> }) {
  const sp = await searchParams;
  const [brokerAccounts, fundTransfers] = await Promise.all([listBrokerAccounts(), listFundTransfers()]);
  const fundsPosition = await getFundsPositions(fundTransfers);
  const angel = brokerAccounts.filter((a) => a.broker === "Angel One");
  const names = new Map(brokerAccounts.map((a) => [a.id, `${a.ownerName} · ${a.clientCode}`]));
  const accountName = (id: string): string => names.get(id) ?? id;

  const rows: FundsBoardRow[] = fundsPosition.map((p) => {
    // required = 0: the standing comparison, not a specific order.
    const msg = checkFunds({ required: 0, recordedAvailable: p.recordedAvailable, brokerAvailable: p.brokerAvailable }).messages[0];
    const state: FundsBoardRow["state"] =
      msg.code === "unreported_deposit" ? "deposit" : msg.code === "unreported_withdrawal" ? "withdrawal" : msg.code === "broker_unavailable" ? "unknown" : msg.severity === "error" ? "short" : "ok";
    return { id: p.brokerAccountId, label: accountName(p.brokerAccountId), books: p.recordedAvailable, angel: p.brokerAvailable, state, text: msg.text };
  });

  const months = [...new Set(fundTransfers.map((t) => t.transferDate.slice(0, 7)))].sort().reverse();
  const history = fundTransfers.filter((t) => (!sp.a || t.brokerAccountId === sp.a) && (!sp.m || t.transferDate.startsWith(sp.m)));
  const link = (patch: { a?: string | null; m?: string | null }) => {
    const q = new URLSearchParams();
    const a = patch.a === undefined ? sp.a : patch.a;
    const m = patch.m === undefined ? sp.m : patch.m;
    if (a) q.set("a", a);
    if (m) q.set("m", m);
    const qs = q.toString();
    return qs ? `${ROUTES.fundsRegister}?${qs}` : ROUTES.fundsRegister;
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-[13px] font-medium transition ${active ? "bg-brand-blue text-white" : "bg-raised text-muted hover:text-ink"}`;
  const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Wealth"
        title="Funds Register"
        description="Every deposit into, or withdrawal from, an Angel account with its date. Before each order the portal checks Angel's live funds; when Angel and this register disagree, report the missing entry."
        actions={<Button variant="outline" href={ROUTES.ledger}>Angel ledger</Button>}
      />

      <FundsBoard rows={rows} accounts={angel.map((a) => ({ id: a.id, label: `${a.ownerName} · ${a.clientCode}` }))} />

      <Card title="Reported deposits and withdrawals" description="Click a date to open the Angel ledger for that day." padded={false}>
        {fundTransfers.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-line px-5 py-3 sm:px-6">
            <a href={link({ a: null })} className={chip(!sp.a)}>All accounts</a>
            {angel.map((a) => (
              <a key={a.id} href={link({ a: a.id })} className={chip(sp.a === a.id)}>{a.ownerName}</a>
            ))}
            <span className="mx-1 hidden w-px bg-line sm:block" />
            <a href={link({ m: null })} className={chip(!sp.m)}>All months</a>
            {months.slice(0, 6).map((m) => (
              <a key={m} href={link({ m })} className={chip(sp.m === m)}>{monthLabel(m)}</a>
            ))}
          </div>
        )}
        <DataTable columns={transferColumns(accountName)} rows={history} emptyMessage={fundTransfers.length ? "Nothing for this account and month." : "No deposits or withdrawals reported yet."} />
      </Card>
    </div>
  );
}
