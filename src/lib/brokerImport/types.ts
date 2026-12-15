// Parsed Angel One statements. The parsers in this folder are pure: they take
// text lines (from a PDF) or sheet rows (from an Excel file) and return these
// records. The office-PC importer stores them; nothing here touches files,
// the database or the network.

/** One run of text on a PDF line, with its left edge in PDF points. */
export interface TextCell {
  x: number;
  text: string;
}

/** One visual line of a PDF page. */
export interface TextLine {
  page: number;
  y: number;
  cells: TextCell[];
}

export type BrokerReportKind = "CONTRACT_NOTE" | "LEDGER" | "TAX_PNL" | "TRADE_SUMMARY";

export type TradeSide = "BUY" | "SELL";

/** Dates are ISO "yyyy-mm-dd" (India calendar dates, no time zone). */
export type IsoDate = string;

export interface ParsedLedgerEntry {
  /** "Combined" (the main ledger) or another book in the same PDF, e.g. "MTF". */
  book: string;
  date: IsoDate;
  exchange: string;
  description: string;
  debit: number;
  credit: number;
  /** Positive = money with Angel (credit balance). */
  balance: number;
  isOpening: boolean;
}

export interface ParsedLedger {
  kind: "LEDGER";
  clientCode: string;
  clientName: string;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  entries: ParsedLedgerEntry[];
  /** Rows whose running balance did not follow from the previous row. */
  balanceBreaks: number;
}

export interface ParsedTrade {
  tradeDate: IsoDate;
  /** "HH:MM:SS" when the source gives it. */
  tradeTime?: string;
  exchange: string;
  segment: string;
  symbol: string;
  scripName: string;
  isin?: string;
  side: TradeSide;
  quantity: number;
  price: number;
  /** Net rate per unit after brokerage, where the source gives it. */
  netRate?: number;
  brokerage: number;
  /** STT, GST, exchange, SEBI, stamp duty and other levies. */
  otherCharges: number;
  /** "DELIVERY" | "INTRADAY" | "FNO" | ... as printed. */
  product: string;
  orderNo?: string;
  tradeNo?: string;
  settlementNo?: string;
  contractNoteNo?: string;
}

export interface ParsedTradeSummary {
  kind: "TRADE_SUMMARY";
  clientCode: string;
  clientName: string;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  trades: ParsedTrade[];
  /** Per day, Angel's printed grand total (signed: negative = paid). */
  dayTotals: { date: IsoDate; segment: string; grandTotal: number; computed: number }[];
}

export interface ParsedObligation {
  exchange: string;
  payInPayOut: number;
  stt: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  exchangeCharges: number;
  sebiFees: number;
  stampDuty: number;
  ipfCharges: number;
  otherCharges: number;
}

export interface ParsedContractNote {
  kind: "CONTRACT_NOTE";
  clientCode: string;
  clientName: string;
  contractNoteNo: string;
  tradeDate: IsoDate;
  settlementDate?: IsoDate;
  totalBrokerage: number;
  obligations: ParsedObligation[];
  trades: ParsedTrade[];
}

export interface ParsedRealisedRow {
  /** Section as printed, e.g. "Intraday (Speculation)", "Delivery P&L", "Futures", "Options". */
  section: string;
  category: "INTRADAY" | "DELIVERY" | "BUYBACK" | "FUTURES" | "OPTIONS" | "OTHER";
  isin?: string;
  symbol: string;
  quantity: number;
  buyDate?: IsoDate;
  sellDate?: IsoDate;
  buyValue: number;
  sellValue: number;
  charges: number;
  stt: number;
  netPnl: number;
  longTerm: number;
  shortTerm: number;
  purchaseType?: string;
  raw: Record<string, string | number>;
}

export interface ParsedDividend {
  isin?: string;
  symbol: string;
  date: IsoDate;
  quantity: number;
  rate: number;
  amount: number;
}

/** One open holding in Angel's tax P&L ("Open Holdings as of" + "Qty Breakup"). */
export interface ParsedOpenHolding {
  asOf: IsoDate;
  isin?: string;
  symbol: string;
  quantity: number;
  avgBuyPrice: number;
  buyValue: number;
  closingRate: number;
  stUnrealised: number;
  ltUnrealised: number;
  ltQty: number;
  stQty: number;
}

export interface ParsedTaxPnl {
  kind: "TAX_PNL";
  clientCode: string;
  clientName: string;
  financialYear: string;
  periodFrom: IsoDate;
  periodTo: IsoDate;
  /** Every "label: number" pair of the Summary sheet. */
  summary: Record<string, number>;
  realised: ParsedRealisedRow[];
  dividends: ParsedDividend[];
  /** Holdings still open on the statement date, split long / short term by Angel (FIFO since 2010). */
  openHoldings: ParsedOpenHolding[];
}

export type ParsedReport = ParsedLedger | ParsedTradeSummary | ParsedContractNote | ParsedTaxPnl;
