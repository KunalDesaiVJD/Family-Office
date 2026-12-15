// Angel statements as the portal shows them (see src/server/data/brokerStatements.ts).

export type BrokerTradeSourceKind = "CONTRACT_NOTE" | "TRADE_SUMMARY" | "SMARTAPI";

export interface BrokerTradeRow {
  id: string;
  brokerAccountId: string;
  account: string;
  clientCode: string;
  memberId: string;
  panId: string;
  tradeDate: string;
  tradeTime: string;
  exchange: string;
  segment: string;
  product: string;
  symbol: string;
  isin: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  value: number;
  brokerage: number;
  otherCharges: number;
  orderNo: string;
  tradeNo: string;
  contractNoteNo: string;
  source: BrokerTradeSourceKind;
}

export interface BrokerLedgerRow {
  id: string;
  account: string;
  book: string;
  date: string;
  exchange: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  isOpening: boolean;
}

export interface BrokerStatementFile {
  id: string;
  account: string;
  clientCode: string;
  kind: "CONTRACT_NOTE" | "LEDGER" | "TAX_PNL" | "TRADE_SUMMARY" | "SMARTAPI_TRADEBOOK";
  status: "IMPORTED" | "SUPERSEDED" | "FAILED" | "SKIPPED";
  fileName: string;
  periodFrom: string;
  periodTo: string;
  rowCount: number;
  message: string;
  importedAt: string;
}

export interface BrokerPnlStatementRow {
  id: string;
  account: string;
  financialYear: string;
  periodFrom: string;
  periodTo: string;
  stcg: number;
  ltcg: number;
  intraday: number;
  futures: number;
  options: number;
  fnoFromRows: number;
  charges: number;
  stt: number;
  dpCharges: number;
  dividends: number;
  taxable: number;
  ledgerClosing: number;
  realisedCount: number;
  /** Unrealised gain or loss on open holdings at Angel's closing rate on the statement date. */
  stUnrealised: number;
  ltUnrealised: number;
}

export interface BrokerRealisedRow {
  id: string;
  account: string;
  financialYear: string;
  category: string;
  symbol: string;
  isin: string;
  quantity: number;
  buyDate: string;
  sellDate: string;
  buyValue: number;
  sellValue: number;
  charges: number;
  netPnl: number;
  longTerm: number;
  shortTerm: number;
}

export interface BrokerDividendRow {
  id: string;
  account: string;
  financialYear: string;
  symbol: string;
  date: string;
  quantity: number;
  rate: number;
  amount: number;
}
