"use server";

import { ROUTES } from "@/config/routes";
import { stockHref } from "@/lib/portfolio/stockHref";
import { getSession } from "@/server/auth/session";
import { searchInstruments } from "@/server/data/trading";
import { getDb } from "@/server/db";

export interface SearchHit {
  /** Group heading in the palette. */
  group: "Stocks" | "Contracts" | "Members" | "Accounts" | "Policies" | "Documents";
  label: string;
  detail: string;
  href: string;
}

const MEMBER_STATUS = { ACTIVE: "Family member", ONBOARDING: "Family member, being set up", INACTIVE: "Inactive member" } as const;
const EQUITY_EXCHANGES = new Set(["NSE", "BSE"]);

/**
 * Everything the command palette can open, for one query: stocks and F&O
 * contracts (Angel's instrument list), members, broker accounts, policies and
 * documents of the signed-in family only.
 */
export async function globalSearch(query: string): Promise<SearchHit[]> {
  const session = await getSession();
  if (!session) return [];
  const q = query.trim();
  if (q.length < 2) return [];
  const tenantId = session.tenant.id;
  const db = getDb();
  const like = { contains: q, mode: "insensitive" as const };

  const [instruments, members, accounts, policies, documents] = await Promise.all([
    searchInstruments(q),
    db.familyMember.findMany({ where: { tenantId, name: like }, select: { id: true, name: true, status: true }, take: 5 }),
    db.brokerAccount.findMany({
      where: { tenantId, OR: [{ clientCode: like }, { ownerName: like }] },
      select: { id: true, clientCode: true, ownerName: true, broker: true },
      take: 5,
    }),
    db.insurancePolicy.findMany({
      where: { tenantId, OR: [{ insurer: like }, { policyNo: like }, { insuredName: like }] },
      select: { id: true, insurer: true, policyNo: true, insuredName: true },
      take: 5,
    }),
    db.document.findMany({ where: { tenantId, name: like }, select: { name: true }, take: 5 }),
  ]);

  const hits: SearchHit[] = [];
  const seenStocks = new Set<string>();
  for (const i of instruments) {
    if (EQUITY_EXCHANGES.has(i.exchange)) {
      const href = stockHref(i.symbol);
      if (seenStocks.has(href)) continue;
      seenStocks.add(href);
      const label = i.symbol.replace(/-EQ$/, "");
      hits.push({ group: "Stocks", label, detail: i.name && i.name !== label ? `${i.name} · ${i.exchange}` : i.exchange, href });
    } else {
      hits.push({
        group: "Contracts",
        label: i.symbol,
        detail: `${i.exchange}${i.expiry ? ` · expires ${i.expiry}` : ""}`,
        href: `${ROUTES.brokerTrade}?x=${encodeURIComponent(i.exchange)}&t=${encodeURIComponent(i.token)}`,
      });
    }
  }
  hits.splice(12);
  for (const m of members) hits.push({ group: "Members", label: m.name, detail: MEMBER_STATUS[m.status], href: `${ROUTES.family}/${m.id}` });
  for (const a of accounts) hits.push({ group: "Accounts", label: a.clientCode, detail: `${a.ownerName} · ${a.broker} statement`, href: `${ROUTES.ledger}?a=${encodeURIComponent(a.id)}` });
  for (const p of policies) hits.push({ group: "Policies", label: `${p.insurer} ${p.policyNo}`, detail: p.insuredName, href: `${ROUTES.insuranceVault}?p=${encodeURIComponent(p.id)}` });
  for (const d of documents) hits.push({ group: "Documents", label: d.name, detail: "Document Vault", href: `${ROUTES.documentVault}?q=${encodeURIComponent(d.name)}` });
  return hits;
}
