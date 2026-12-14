import "server-only";

import { getDb } from "../db";
import { getCurrentTenantId } from "../tenant";
import { listBrokerAccounts } from "./brokers";
import { getFundsPositions, listFundTransfers } from "./funds";
import { listInsurancePolicies, premiumsDueWithin } from "./insurance";
import { getReconciliation } from "./portfolio";
import { ROUTES } from "@/config/routes";
import { checkFunds } from "@/lib/funds/fundsCheck";
import { formatCompactINR, formatDate } from "@/lib/format";
import { baseSymbol } from "@/lib/portfolio/stockView";

export type AttentionTone = "danger" | "warning" | "info";

/** One thing on Home that needs someone to act, with the button that does it. */
export interface AttentionItem {
  id: string;
  tone: AttentionTone;
  title: string;
  detail: string;
  href: string;
  action: string;
}

const REJECTED_DAYS = 3;

/**
 * Everything waiting on the family, in one list: orders to approve, orders
 * Angel rejected, Angel cash that disagrees with the Funds Register,
 * reconciliation breaks, premiums due, corporate actions to approve and
 * accounts that need a fresh Angel login. Most urgent first.
 */
export async function getAttentionItems(): Promise<AttentionItem[]> {
  const tenantId = await getCurrentTenantId();
  if (!tenantId) return [];
  const db = getDb();
  const since = new Date(Date.now() - REJECTED_DAYS * 86_400_000);

  const [toApprove, rejected, corporate, accounts, transfers, policies, recon] = await Promise.all([
    db.order.findMany({
      where: { tenantId, status: "PENDING_APPROVAL" },
      orderBy: { createdAt: "asc" },
      take: 20,
      select: { id: true, symbol: true, side: true, quantity: true, limitPrice: true, brokerAccount: { select: { ownerName: true, clientCode: true } } },
    }),
    db.order.findMany({
      where: { tenantId, status: "REJECTED", updatedAt: { gte: since } },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, symbol: true, side: true, statusReason: true, brokerStatusText: true, brokerAccount: { select: { ownerName: true } } },
    }),
    db.corporateActionProposal.findMany({
      where: { tenantId, status: "PENDING" },
      orderBy: { exDate: "asc" },
      take: 10,
      select: { id: true, symbol: true, kind: true, ratioFrom: true, ratioTo: true, exDate: true },
    }),
    listBrokerAccounts(),
    listFundTransfers(),
    listInsurancePolicies(),
    getReconciliation().catch(() => ({ exceptions: [] as { status: string }[] })),
  ]);

  const items: AttentionItem[] = [];

  for (const o of rejected) {
    items.push({
      id: `rej_${o.id}`,
      tone: "danger",
      title: `${o.side === "BUY" ? "Buy" : "Sell"} ${baseSymbol(o.symbol)} rejected · ${o.brokerAccount.ownerName}`,
      detail: o.statusReason ?? o.brokerStatusText ?? "Angel rejected the order.",
      href: `${ROUTES.orders}?tab=closed`,
      action: "View",
    });
  }

  for (const o of toApprove) {
    const qty = Number(o.quantity);
    const price = o.limitPrice ? Number(o.limitPrice) : 0;
    items.push({
      id: `appr_${o.id}`,
      tone: "warning",
      title: `${o.side === "BUY" ? "Buy" : "Sell"} ${qty} ${baseSymbol(o.symbol)} awaits approval`,
      detail: `${o.brokerAccount.ownerName} · ${o.brokerAccount.clientCode}${price ? ` · limit ${price.toFixed(2)} · ${formatCompactINR(qty * price)}` : ""}`,
      href: `${ROUTES.orders}?tab=open`,
      action: "Approve",
    });
  }

  const reauth = accounts.filter((a) => a.pendingAuth);
  if (reauth.length) {
    items.push({
      id: "reauth",
      tone: "danger",
      title: reauth.length === 1 ? `${reauth[0].ownerName}: Angel login needed` : `${reauth.length} Angel accounts need a fresh login`,
      detail: "Prices, holdings and orders for these accounts pause until the office PC logs in again.",
      href: ROUTES.angelApi,
      action: "Open",
    });
  }

  const positions = await getFundsPositions(transfers);
  const owner = new Map(accounts.map((a) => [a.id, a.ownerName]));
  const mismatched = positions.filter((p) => {
    const code = checkFunds({ required: 0, recordedAvailable: p.recordedAvailable, brokerAvailable: p.brokerAvailable }).messages[0]?.code;
    return code === "unreported_deposit" || code === "unreported_withdrawal";
  });
  if (mismatched.length) {
    const names = mismatched.map((p) => owner.get(p.brokerAccountId) ?? "Account");
    items.push({
      id: "funds",
      tone: "warning",
      title: mismatched.length === 1 ? `Funds mismatch · ${names[0]}` : `Funds mismatch on ${mismatched.length} accounts`,
      detail: `Angel cash differs from the Funds Register. Report the missing deposit or withdrawal${mismatched.length > 1 ? ` (${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""})` : ""}.`,
      href: ROUTES.fundsRegister,
      action: "Report",
    });
  }

  const openRecon = recon.exceptions.filter((e) => e.status !== "Resolved" && e.status !== "Ignored").length;
  if (openRecon) {
    items.push({
      id: "recon",
      tone: "warning",
      title: `${openRecon} reconciliation ${openRecon === 1 ? "break" : "breaks"}`,
      detail: "Our books and Angel's holdings disagree on these shares.",
      href: ROUTES.reconciliation,
      action: "Review",
    });
  }

  for (const c of corporate) {
    const label = c.kind === "BONUS" ? `Bonus ${c.ratioTo}:${c.ratioFrom}` : `Split ${c.ratioFrom}:${c.ratioTo}`;
    items.push({
      id: `ca_${c.id}`,
      tone: "info",
      title: `${c.symbol} ${label} to approve`,
      detail: `Ex-date ${formatDate(c.exDate.toISOString())}. Holdings change only after approval.`,
      href: ROUTES.workflowCentre,
      action: "Approve",
    });
  }

  for (const p of premiumsDueWithin(policies, 30)) {
    items.push({
      id: `prem_${p.id}`,
      tone: "info",
      title: `Premium due · ${p.insuredName}`,
      detail: `${p.insurer} · ${formatCompactINR(p.annualPremium)} by ${formatDate(p.premiumDueDate)}`,
      href: ROUTES.insuranceVault,
      action: "Open",
    });
  }

  return items;
}
