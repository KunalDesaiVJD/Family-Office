import "server-only";

import { lastStatementDay, missingContractNoteDays, weekdaysBetween } from "@/lib/brokerImport/uploadRules";
import { getFinancialYear } from "@/lib/portfolio/financialYear";

import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { day } from "./mappers";

/** For one Angel account: which statements are in, which are missing, and where its Tally vouchers stand. */
export interface ImportCoverageRow {
  brokerAccountId: string;
  owner: string;
  clientCode: string;
  /** Latest statement date per report kind ("" = none imported). */
  ledgerTo: string;
  taxPnlTo: string;
  tradeReportTo: string;
  contractNoteTo: string;
  /** Trade days in Angel's trade report or SmartAPI with no contract note, this financial year. */
  missingContractNotes: string[];
  failedFiles: number;
  /** Weekdays the ledger and tax P&L are behind the last statement day. */
  daysBehind: number;
  liveLogin: boolean;
  tally: { company: string; pending: number; approved: number; failed: number; differences: number } | null;
  /** Plain-language list of what to upload next. */
  todo: string[];
}

export interface ImportCoverage {
  expectedTo: string;
  financialYear: string;
  rows: ImportCoverageRow[];
}

const indiaDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);
const short = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";

export async function getImportCoverage(now = new Date()): Promise<ImportCoverage> {
  const expectedTo = lastStatementDay(now);
  const fy = getFinancialYear(`${expectedTo}T12:00:00Z`);
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return { expectedTo, financialYear: fy.key, rows: [] };
  const db = getDb();
  const fyStart = new Date(`${fy.startDate}T00:00:00Z`);
  const [accounts, files, tradeDays, companies, postings, checks] = await Promise.all([
    db.brokerAccount.findMany({
      where: { tenantId, broker: "Angel One" },
      select: { id: true, clientCode: true, ownerName: true, lastSyncedAt: true, member: { select: { name: true } } },
    }),
    db.brokerImportFile.groupBy({
      by: ["brokerAccountId", "kind", "status"],
      where: { tenantId, brokerAccountId: { not: null } },
      _max: { periodTo: true },
      _count: { _all: true },
    }),
    db.brokerTrade.groupBy({
      by: ["brokerAccountId", "tradeDate", "source"],
      where: { tenantId, tradeDate: { gte: fyStart } },
    }),
    db.tallyCompany.findMany({ where: { tenantId, brokerAccountId: { not: null } }, select: { id: true, companyName: true, brokerAccountId: true } }),
    db.tallyPosting.groupBy({ by: ["tallyCompanyId", "status"], where: { tenantId }, _count: { _all: true } }),
    db.tallyCheck.groupBy({ by: ["tallyCompanyId", "status"], where: { tenantId }, _count: { _all: true } }),
  ]);

  const rows: ImportCoverageRow[] = accounts.map((a) => {
    const latest = (kind: string) =>
      files
        .filter((f) => f.brokerAccountId === a.id && f.kind === kind && f.status !== "FAILED")
        .reduce((m, f) => {
          const d = day(f._max.periodTo);
          return d > m ? d : m;
        }, "");
    const ledgerTo = latest("LEDGER");
    const taxPnlTo = latest("TAX_PNL");
    const tradeReportTo = latest("TRADE_SUMMARY");
    const contractNoteTo = latest("CONTRACT_NOTE");
    const failedFiles = files.filter((f) => f.brokerAccountId === a.id && f.status === "FAILED").reduce((t, f) => t + f._count._all, 0);
    const own = tradeDays.filter((t) => t.brokerAccountId === a.id);
    const missing = missingContractNoteDays(
      own.filter((t) => t.source !== "CONTRACT_NOTE").map((t) => day(t.tradeDate)),
      own.filter((t) => t.source === "CONTRACT_NOTE").map((t) => day(t.tradeDate)),
    );
    const statementTo = [ledgerTo, taxPnlTo].filter(Boolean).sort()[0] ?? "";
    const daysBehind = statementTo ? weekdaysBetween(statementTo, expectedTo) : 0;
    const liveLogin = a.lastSyncedAt ? indiaDay(a.lastSyncedAt) >= expectedTo : false;

    const company = companies.find((c) => c.brokerAccountId === a.id);
    const count = (list: { tallyCompanyId: string; status: string; _count: { _all: number } }[], status: string) =>
      list.filter((p) => p.tallyCompanyId === company?.id && p.status === status).reduce((t, p) => t + p._count._all, 0);
    const tally = company
      ? {
          company: company.companyName,
          pending: count(postings, "PENDING"),
          approved: count(postings, "APPROVED"),
          failed: count(postings, "FAILED"),
          differences: count(checks, "DIFFERENCE"),
        }
      : null;

    const todo: string[] = [];
    if (!ledgerTo) todo.push("Ledger for this year");
    else if (ledgerTo < expectedTo) todo.push(`Ledger from ${short(ledgerTo)} to ${short(expectedTo)}`);
    if (!taxPnlTo) todo.push("Tax P&L statement for this year");
    else if (taxPnlTo < expectedTo) todo.push(`Tax P&L up to ${short(expectedTo)} (holdings and gains)`);
    if (tradeReportTo && tradeReportTo < expectedTo) todo.push(`Trade report from ${short(tradeReportTo)}`);
    if (missing.length) {
      todo.push(
        `Contract notes for ${missing.length} trade ${missing.length === 1 ? "day" : "days"}: ${missing.slice(0, 4).map(short).join(", ")}${missing.length > 4 ? " and more" : ""}`,
      );
    }
    if (failedFiles) todo.push(`${failedFiles} ${failedFiles === 1 ? "file" : "files"} could not be read: see the list below`);
    if (!company) todo.push("Tally company not linked for this account (Master Data, Tally Companies)");

    return {
      brokerAccountId: a.id,
      owner: a.member?.name ?? a.ownerName,
      clientCode: a.clientCode,
      ledgerTo,
      taxPnlTo,
      tradeReportTo,
      contractNoteTo,
      missingContractNotes: missing,
      failedFiles,
      daysBehind,
      liveLogin,
      tally,
      todo,
    };
  });
  return { expectedTo, financialYear: fy.key, rows: rows.sort((x, y) => y.todo.length - x.todo.length || x.owner.localeCompare(y.owner)) };
}
