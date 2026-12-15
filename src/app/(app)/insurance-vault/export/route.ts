import ExcelJS from "exceljs";

import { getSession } from "@/server/auth/session";
import { listInsurancePolicies } from "@/server/data/insurance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The policy register as an Excel workbook. */
export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const policies = await listInsurancePolicies();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Policies", { views: [{ state: "frozen", ySplit: 1 }] });
  const money = "#,##,##0";
  ws.columns = [
    { header: "Insured", key: "insuredName", width: 24 },
    { header: "Insurer", key: "insurer", width: 22 },
    { header: "Type", key: "type", width: 12 },
    { header: "Policy no.", key: "policyNo", width: 18 },
    { header: "Cover", key: "sumAssured", width: 16, style: { numFmt: money } },
    { header: "Annual premium", key: "annualPremium", width: 16, style: { numFmt: money } },
    { header: "Next due", key: "due", width: 14, style: { numFmt: "dd-mmm-yyyy" } },
    { header: "Nominee", key: "nominee", width: 22 },
    { header: "Status", key: "status", width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const p of policies) ws.addRow({ ...p, due: p.premiumDueDate ? new Date(p.premiumDueDate) : null });
  const body = await wb.xlsx.writeBuffer();
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="insurance-policies_${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
