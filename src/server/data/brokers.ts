import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";
import { iso, lower, num } from "./mappers";
import type { BrokerAccount, BrokerName } from "@/types";

export function listBrokerAccounts(): Promise<BrokerAccount[]> {
  return withTenant([], async (tenantId) => {
    const rows = await getDb().brokerAccount.findMany({
      where: { tenantId },
      orderBy: { ownerName: "asc" },
      include: { demat: true },
    });
    return rows.map((a) => ({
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
      equityValue: num(a.equityValue),
      cashBalance: num(a.cashBalance),
      connectionStatus: lower(a.connectionStatus),
      lastSyncedAt: iso(a.lastSyncedAt),
      pendingAuth: a.pendingAuth,
    }));
  });
}
