import "server-only";

import type { FundsBoardRow } from "@/components/funds/FundsBoard";
import { checkFunds } from "@/lib/funds/fundsCheck";
import type { BrokerAccount } from "@/types";
import type { FundTransfer } from "@/types/funds";
import { listBrokerAccounts } from "./brokers";
import { getFundsPositions, listFundTransfers } from "./funds";
import { getStatementBook } from "./statementBook";
import { getCurrentTenantId } from "../tenant";

export interface FundsOverview {
  brokerAccounts: BrokerAccount[];
  fundTransfers: FundTransfer[];
  /** Funds check per Angel account: our register against Angel's live funds. */
  rows: FundsBoardRow[];
  /** Angel accounts for the report form. */
  accounts: { id: string; label: string }[];
  accountName: (id: string) => string;
}

/** Everything the Funds Register shows, shared with Home. */
export async function getFundsOverview(): Promise<FundsOverview> {
  const [brokerAccounts, fundTransfers] = await Promise.all([listBrokerAccounts(), listFundTransfers()]);
  const tenantId = await getCurrentTenantId();
  const [positions, book] = await Promise.all([
    getFundsPositions(fundTransfers),
    tenantId ? getStatementBook(tenantId).catch(() => null) : Promise.resolve(null),
  ]);
  const names = new Map(brokerAccounts.map((a) => [a.id, `${a.ownerName} · ${a.clientCode}`]));
  const accountName = (id: string): string => names.get(id) ?? id;

  const rows: FundsBoardRow[] = positions.map((p) => {
    // required = 0: the standing comparison, not a specific order.
    const msg = checkFunds({ required: 0, recordedAvailable: p.recordedAvailable, brokerAvailable: p.brokerAvailable }).messages[0];
    const state: FundsBoardRow["state"] =
      msg.code === "unreported_deposit" ? "deposit" : msg.code === "unreported_withdrawal" ? "withdrawal" : msg.code === "broker_unavailable" ? "unknown" : msg.severity === "error" ? "short" : "ok";
    const st = book?.get(p.brokerAccountId);
    const statement = st?.inUse ? { cash: st.cash, asOf: st.asOf } : null;
    const text = statement && p.brokerAvailable === null ? `No live Angel login. Angel's ledger balance on ${statement.asOf} (statement) is shown for reference.` : msg.text;
    return { id: p.brokerAccountId, label: accountName(p.brokerAccountId), books: p.recordedAvailable, angel: p.brokerAvailable, state, text, statement };
  });

  const accounts = brokerAccounts.filter((a) => a.broker === "Angel One").map((a) => ({ id: a.id, label: `${a.ownerName} · ${a.clientCode}` }));
  return { brokerAccounts, fundTransfers, rows, accounts, accountName };
}
