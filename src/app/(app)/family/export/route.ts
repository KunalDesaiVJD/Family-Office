import ExcelJS from "exceljs";

import { getSession } from "@/server/auth/session";
import { listMemberSummaries } from "@/server/data/memberView";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Members, their Angel accounts and PAN mapping as an Excel workbook. */
export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const members = await listMemberSummaries();

  const wb = new ExcelJS.Workbook();
  const money = "#,##,##0";
  const ws = wb.addWorksheet("Members", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = [
    { header: "Member", key: "name", width: 28 },
    { header: "Relationship", key: "relationship", width: 14 },
    { header: "PAN", key: "pan", width: 14 },
    { header: "Angel accounts", key: "accounts", width: 22 },
    { header: "Holdings", key: "equity", width: 16, style: { numFmt: money } },
    { header: "Angel cash", key: "cash", width: 16, style: { numFmt: money } },
    { header: "Value", key: "value", width: 16, style: { numFmt: money } },
    { header: "Insurance cover", key: "cover", width: 16, style: { numFmt: money } },
  ];
  for (const m of members) {
    ws.addRow({
      name: m.name,
      relationship: m.relationship,
      pan: m.pan,
      accounts: m.accounts.map((a) => a.clientCode).join(", "),
      equity: m.equity,
      cash: m.cash,
      value: m.value,
      cover: m.insuranceCover,
    });
  }
  ws.getRow(1).font = { bold: true };

  const acc = wb.addWorksheet("Accounts", { views: [{ state: "frozen", ySplit: 1 }] });
  acc.columns = [
    { header: "Member", key: "member", width: 28 },
    { header: "PAN", key: "pan", width: 14 },
    { header: "Broker", key: "broker", width: 12 },
    { header: "Client code", key: "code", width: 14 },
    { header: "Demat (BO id)", key: "demat", width: 20 },
    { header: "Last synced", key: "synced", width: 20 },
  ];
  for (const m of members) {
    for (const a of m.accounts) {
      acc.addRow({ member: m.name, pan: m.pan, broker: a.broker, code: a.clientCode, demat: a.demat?.boId ?? "", synced: a.lastSyncedAt || "Never" });
    }
  }
  acc.getRow(1).font = { bold: true };

  const day = new Date().toISOString().slice(0, 10);
  const body = await wb.xlsx.writeBuffer();
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="family-members_${day}.xlsx"`,
    },
  });
}
