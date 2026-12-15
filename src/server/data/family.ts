import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { day, lower, num } from "./mappers";
import { getStatementBook } from "./statementBook";
import type { FamilyMember, LegalEntity, PanRecord } from "@/types";

export function listFamilyMembers(): Promise<FamilyMember[]> {
  return withTenant([], async (tenantId) => {
    const [rows, book] = await Promise.all([
      getDb().familyMember.findMany({
        where: { tenantId },
        orderBy: { name: "asc" },
        include: {
          panProfile: { include: { legalEntities: { select: { id: true } } } },
          brokerAccounts: { select: { id: true, equityValue: true, cashBalance: true } },
        },
      }),
      getStatementBook(tenantId).catch(() => new Map()),
    ]);
    // Accounts without a live sync since Angel's latest statement are valued from the statement.
    const accountValue = (a: { id: string; equityValue: Parameters<typeof num>[0]; cashBalance: Parameters<typeof num>[0] }) => {
      const st = book.get(a.id);
      return st?.inUse ? st.equity + st.cash : num(a.equityValue) + num(a.cashBalance);
    };
    return rows.map((m) => ({
      id: m.id,
      tenantId: m.tenantId,
      name: m.name,
      relationship: lower(m.relationship),
      pan: m.panProfile?.pan ?? "",
      entityIds: m.panProfile?.legalEntities.map((e) => e.id) ?? [],
      governanceRole: m.governanceRole ?? "",
      // Listed equity plus Angel cash from the last sync; a hand-entered figure
      // is used only for members with no broker account.
      netWorth: m.brokerAccounts.length
        ? m.brokerAccounts.reduce((t, a) => t + accountValue(a), 0)
        : num(m.netWorth),
      status: lower(m.status),
      joinedAt: day(m.joinedAt),
    }));
  });
}

export function listLegalEntities(): Promise<LegalEntity[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().legalEntity.findMany({
      where: { tenantId },
      orderBy: { name: "asc" },
      include: { panProfile: { select: { pan: true } } },
    });
    return rows.map((e) => ({
      id: e.id,
      tenantId: e.tenantId,
      name: e.name,
      type: lower(e.type),
      pan: e.panProfile?.pan ?? "",
      jurisdiction: e.jurisdiction ?? "",
      incorporatedOn: e.incorporatedOn ? day(e.incorporatedOn) : undefined,
    }));
  });
}

export function listPanRecords(): Promise<PanRecord[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().panProfile.findMany({
      where: { tenantId },
      orderBy: { holderName: "asc" },
      include: {
        familyMembers: { select: { name: true, relationship: true } },
        legalEntities: { select: { name: true, type: true } },
      },
    });
    return rows.map((p) => {
      const member = p.familyMembers[0];
      const entity = p.legalEntities[0];
      return {
        id: p.id,
        tenantId: p.tenantId,
        pan: p.pan,
        holderName: p.holderName,
        holderType: lower(p.holderType),
        subtype: entity ? lower(entity.type) : member ? lower(member.relationship) : "",
        linkedTo: entity?.name ?? member?.name ?? "",
        status: p.isActive ? "active" : "inactive",
      };
    });
  });
}
