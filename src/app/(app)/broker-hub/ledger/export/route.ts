import ExcelJS from "exceljs";

import { LEDGER_TYPE_LABEL, type LedgerEntryType } from "@/lib/ledger/statement";
import { getSession } from "@/server/auth/session";
import { getStatementPage } from "@/server/data/ledgerStatement";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The statement on screen (account, book, period, filters) as an Excel workbook. */
export async function GET(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const sp = new URL(request.url).searchParams;
  const type = (sp.get("type") ?? "") in LEDGER_TYPE_LABEL ? (sp.get("type") as LedgerEntryType) : "";
  const { account, statement: s, book } = await getStatementPage({
    accountId: sp.get("a") ?? undefined,
    book: sp.get("book") ?? undefined,
    from: sp.get("from") ?? undefined,
    to: sp.get("to") ?? undefined,
    type,
    query: sp.get("q") ?? undefined,
  });
  if (!account || !s) return new Response("No ledger for this account.", { status: 404 });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Ledger", { views: [{ state: "frozen", ySplit: 5 }] });
  ws.columns = [
    { key: "date", width: 12 },
    { key: "particulars", width: 60 },
    { key: "type", width: 20 },
    { key: "exchange", width: 10 },
    { key: "debit", width: 16 },
    { key: "credit", width: 16 },
    { key: "balance", width: 18 },
    { key: "drcr", width: 6 },
  ];
  ws.addRow([`${account.name} · ${account.clientCode} · Angel One ${book} ledger`]).font = { bold: true, size: 13 };
  ws.addRow([`Period ${s.from} to ${s.to}${type ? ` · ${LEDGER_TYPE_LABEL[type]}` : ""}${sp.get("q") ? ` · search "${sp.get("q")}"` : ""}`]);
  ws.addRow([]);
  ws.addRow([]);
  const head = ws.addRow(["Date", "Particulars", "Type", "Exchange", "Debit", "Credit", "Balance", "Dr/Cr"]);
  head.font = { bold: true };
  const money = "#,##,##0.00";
  const balRow = (date: string, text: string, bal: number, bold = false, debit?: number, credit?: number) => {
    const r = ws.addRow({ date: new Date(`${date}T00:00:00Z`), particulars: text, debit, credit, balance: Math.abs(bal), drcr: bal >= 0 ? "Cr" : "Dr" });
    if (bold) r.font = { bold: true };
    return r;
  };
  if (!type && !sp.get("q")) balRow(s.from, "Opening balance", s.opening, true);
  for (const e of s.rows) {
    ws.addRow({
      date: new Date(`${e.date}T00:00:00Z`),
      particulars: e.description,
      type: LEDGER_TYPE_LABEL[e.type],
      exchange: e.exchange.toUpperCase(),
      debit: e.debit || undefined,
      credit: e.credit || undefined,
      balance: Math.abs(e.balance),
      drcr: e.balance >= 0 ? "Cr" : "Dr",
    });
  }
  balRow(s.to, "Period total · closing balance", s.closing, true, s.totalDebit, s.totalCredit);
  ws.getColumn("date").numFmt = "dd-mmm-yyyy";
  for (const k of ["debit", "credit", "balance"]) ws.getColumn(k).numFmt = money;

  const buf = await wb.xlsx.writeBuffer();
  const name = `angel-ledger_${account.clientCode}_${book.toLowerCase()}_${s.from}_to_${s.to}.xlsx`;
  return new Response(buf, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
