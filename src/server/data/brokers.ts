import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, lower, num } from "./mappers";
import { getStatementBook } from "./statementBook";
import type { BrokerAccount, BrokerName } from "@/types";

export function listBrokerAccounts(): Promise<BrokerAccount[]> {
  return withTenant([], async (tenantId) => {
    const [rows, book] = await Promise.all([
      getDb().brokerAccount.findMany({
        where: { tenantId },
        orderBy: { ownerName: "asc" },
        include: { demat: true },
      }),
      getStatementBook(tenantId).catch(() => new Map()),
    ]);
    return rows.map((a) => {
      const st = book.get(a.id);
      const fromStatement = Boolean(st?.inUse);
      return {
      id: a.id,
      tenantId: a.tenantId,
      memberId: a.memberId ?? "",
      ownerName: a.ownerName,
      broker: a.broker as BrokerName,
      clientCode: a.clientCode,
      demat: {
        id: a.demat?.id ?? "",
        tenantId: a.tenantId,
        dpId: a.demat?.dpId ?? "",
        boId: a.demat?.boId ?? "",
        depository: a.demat?.depository ?? "CDSL",
      },
      equityValue: fromStatement ? st!.equity : num(a.equityValue),
      cashBalance: fromStatement ? st!.cash : num(a.cashBalance),
      connectionStatus: lower(a.connectionStatus),
      lastSyncedAt: iso(a.lastSyncedAt),
      pendingAuth: a.pendingAuth,
      valuationSource: fromStatement ? "statement" : a.lastSyncedAt ? "live" : undefined,
      valuationAsOf: fromStatement ? st!.asOf : iso(a.lastSyncedAt).slice(0, 10) || undefined,
      } satisfies BrokerAccount;
    });
  });
}
