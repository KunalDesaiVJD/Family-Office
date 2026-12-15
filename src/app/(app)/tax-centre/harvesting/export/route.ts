import { requireSession } from "@/server/auth/session";
import { getHarvestData, parseHarvestSettings } from "@/server/data/harvest";

const csv = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The harvesting plan as a CSV file: one section per table, for the CA or Excel. */
export async function GET(req: Request) {
  await requireSession();
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const data = await getHarvestData(parseHarvestSettings(sp));
  if (!data) return new Response("Sign in again.", { status: 401 });
  const { plan } = data;
  const lines: string[] = [];
  const row = (...v: unknown[]) => lines.push(v.map(csv).join(","));
  row(`Tax harvesting plan ${data.financialYear}, worked out ${plan.asOf}. Estimates, not tax advice.`);
  row();
  row("Member", "PAN", "Realised STCG", "Realised LTCG", "Other ST", "Other LT", "B/f ST loss", "B/f LT loss", "Surcharge", "Tax now", "Tax after plan", "Tax saved", "Future tax avoided", "Charges", "Net benefit", "LTCG exemption left after plan");
  for (const t of plan.taxpayers)
    row(t.name, t.pan, t.realised.st.toFixed(2), t.realised.lt.toFixed(2), t.adjust?.otherSt ?? 0, t.adjust?.otherLt ?? 0, t.adjust?.bfStLoss ?? 0, t.adjust?.bfLtLoss ?? 0, `${t.surcharge * 100}%`, t.before.tax, t.after.tax, t.taxSaved, t.futureTaxAvoided, t.charges, t.netBenefit, t.after.exemptionLeft);
  row();
  row("Suggested sales (sell today, buy back next trading day)");
  row("Member", "Account", "Stock", "Type", "Quantity", "Price", "Value", "Short-term gain", "Long-term gain", "Tax saved", "Future tax avoided", "Charges", "Net benefit", "1% move", "Orders");
  const name = new Map(plan.taxpayers.map((t) => [t.key, t.name]));
  for (const s of plan.taxpayers.flatMap((t) => t.suggestions))
    row(name.get(s.taxpayer), s.account, s.symbol, s.kind === "BOOK_LOSS" ? "Book loss" : "Use exemption", s.quantity, s.price, s.value, s.stGain, s.ltGain, s.taxSaved, s.futureTaxAvoided, s.charges, s.netBenefit, s.gapRisk1pct, s.noOrders ? "Plan only" : "Portal");
  row();
  row(`Term changes before ${plan.fyEnd}`);
  row("Member", "Account", "Stock", "Advice", "Quantity", "Gain", "Long term from", "Tax difference");
  for (const d of plan.deadlines)
    row(name.get(d.taxpayer), d.account, d.symbol, d.kind === "WAIT_FOR_LONG_TERM" ? "Wait to sell (gain turns long term)" : "Book loss before it turns long term", d.quantity, d.gain, d.longTermFrom, d.taxDifference);
  row();
  row("Open lots");
  row("Member", "Account", "Stock", "Bought on", "Quantity", "Cost per share", "Price", "Gain", "Term", "Long term from", "Source");
  for (const l of plan.lots)
    row(name.get(l.taxpayer), l.account, l.symbol, l.buyDate ?? "Before statement date", l.quantity, l.costPerShare.toFixed(2), l.price, l.gain, l.term, l.longTermFrom ?? "", l.source === "angel" ? "Angel tax P&L" : "Our books");
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fwos-tax-harvest-plan-${plan.asOf}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
