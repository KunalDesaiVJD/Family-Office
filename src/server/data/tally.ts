import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, iso, lower, num, numOrNull } from "./mappers";
import type { ReconciliationException, TallyCheckArea, TallyCheckRow, TallyCompany, TallyLinkedCompany, TallyPostingLine, TallyPostingRow } from "@/types";

export function listTallyCompanies(): Promise<TallyCompany[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().tallyCompany.findMany({
      where: { tenantId },
      orderBy: { companyName: "asc" },
    });
    return rows.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      entityId: c.entityId ?? "",
      companyName: c.companyName,
      gstin: c.gstin ?? "",
      financialYear: c.financialYear,
      lastSyncedAt: iso(c.lastSyncedAt),
      syncState: lower(c.syncState),
      ledgerCount: c.ledgerCount,
      closingBalance: num(c.closingBalance),
    }));
  });
}

/** Open and in-review exceptions, optionally limited to one source. */
export function listOpenExceptions(source?: string): Promise<ReconciliationException[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().reconciliationException.findMany({
      where: { tenantId, status: { not: "RESOLVED" }, ...(source ? { source } : {}) },
      orderBy: { raisedAt: "desc" },
    });
    return rows.map((e) => ({
      id: e.id,
      tenantId: e.tenantId,
      source: e.source,
      description: e.description,
      severity: lower(e.severity),
      amount: num(e.amount),
      status: lower(e.status),
      raisedAt: iso(e.raisedAt),
    }));
  });
}

/** Tally companies linked to an Angel account, with their latest match state. */
export function listLinkedTallyCompanies(): Promise<TallyLinkedCompany[]> {
  return withTenant([], async (tenantId) => {
    const db = getDb();
    const rows = await db.tallyCompany.findMany({ where: { tenantId, brokerAccountId: { not: null } }, orderBy: { companyName: "asc" } });
    const accounts = await db.brokerAccount.findMany({
      where: { tenantId, id: { in: rows.map((r) => r.brokerAccountId!) } },
      select: { id: true, clientCode: true, ownerName: true },
    });
    const byId = new Map(accounts.map((a) => [a.id, a]));
    return rows.map((c) => ({
      id: c.id,
      companyName: c.companyName,
      clientCode: byId.get(c.brokerAccountId!)?.clientCode ?? "",
      ownerName: byId.get(c.brokerAccountId!)?.ownerName ?? "",
      brokerLedger: c.brokerLedger,
      investmentLedger: c.investmentLedger,
      chargesLedger: c.chargesLedger,
      bankLedger: c.bankLedger ?? "",
      autoPost: c.autoPost,
      postFrom: day(c.postFrom),
      tallyOnline: c.tallyOnline,
      lastSyncedAt: iso(c.lastSyncedAt),
      brokerBalance: num(c.brokerBalance),
      angelBalance: numOrNull(c.angelBalance),
      angelBalanceDate: day(c.angelBalanceDate),
      brokerBalanceOnAngelDate: numOrNull(c.brokerBalanceOnAngelDate),
    }));
  });
}

/** Vouchers queued for Tally: everything not yet in Tally, plus the latest posted. */
export function listTallyPostings(): Promise<TallyPostingRow[]> {
  return withTenant([], async (tenantId) => {
    const db = getDb();
    const [open, done] = await Promise.all([
      db.tallyPosting.findMany({ where: { tenantId, status: { in: ["PENDING", "APPROVED", "FAILED"] } }, orderBy: [{ voucherDate: "asc" }, { key: "asc" }] }),
      db.tallyPosting.findMany({ where: { tenantId, status: { in: ["POSTED", "REJECTED"] } }, orderBy: { updatedAt: "desc" }, take: 50 }),
    ]);
    return [...open, ...done].map((p) => ({
      id: p.id,
      tallyCompanyId: p.tallyCompanyId,
      key: p.key,
      kind: lower(p.kind),
      voucherDate: day(p.voucherDate),
      voucherType: p.voucherType,
      amount: num(p.amount),
      angelAmount: num(p.angelAmount),
      lines: (p.lines as unknown as TallyPostingLine[]) ?? [],
      source: p.source,
      estimated: p.estimated,
      status: lower(p.status),
      tallyVoucher: p.tallyVoucher ?? "",
      error: p.error ?? "",
      postedAt: iso(p.postedAt),
    }));
  });
}

/** Latest Angel-versus-Tally checks. */
export function listTallyChecks(): Promise<TallyCheckRow[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().tallyCheck.findMany({ where: { tenantId }, orderBy: [{ checkDate: "desc" }, { label: "asc" }] });
    return rows.map((c) => ({
      id: c.id,
      tallyCompanyId: c.tallyCompanyId,
      area: c.area as TallyCheckArea,
      checkDate: day(c.checkDate),
      label: c.label,
      angelValue: numOrNull(c.angelValue),
      tallyValue: numOrNull(c.tallyValue),
      difference: numOrNull(c.difference),
      status: lower(c.status),
      reason: c.reason ?? "",
    }));
  });
}
