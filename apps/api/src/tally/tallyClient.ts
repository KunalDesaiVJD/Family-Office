// Minimal client for TallyPrime's XML-over-HTTP interface (port 9000 by
// default). Only what the Angel -> Tally sync needs: read vouchers and stock
// items of one company, and import vouchers and stock items.

export const xmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const unescape = (s: string): string =>
  s
    .replace(/&#(\d+);/g, (_, n) => (Number(n) < 32 ? "" : String.fromCharCode(Number(n))))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const tag = (block: string, name: string): string => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return m ? unescape(m[1].trim()) : "";
};

const blocks = (xml: string, name: string): string[] =>
  [...xml.matchAll(new RegExp(`<${name}[\\s>][\\s\\S]*?</${name}>`, "g"))].map((m) => m[0]);

/** Tally "20261201" from "2026-12-01". */
export const tallyDate = (iso: string): string => iso.replace(/-/g, "");
const isoDate = (d: string): string => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

export interface TallyLedgerLine {
  ledger: string;
  /** Tally sign: negative = debit, positive = credit. */
  amount: number;
}

export interface TallyVoucher {
  date: string;
  type: string;
  number: string;
  narration: string;
  guid: string;
  lines: TallyLedgerLine[];
}

export interface ImportResult {
  created: number;
  altered: number;
  errors: number;
  lastVchId?: string;
  raw: string;
}

export class TallyClient {
  constructor(
    private readonly url: string,
    private readonly company: string,
  ) {}

  private async post(body: string): Promise<string> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8" },
      body,
      signal: AbortSignal.timeout(600_000),
    });
    if (!res.ok) throw new Error(`Tally HTTP ${res.status}`);
    return res.text();
  }

  /** Companies currently open in Tally. */
  async openCompanies(): Promise<string[]> {
    const xml = await this.post(
      `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FwosCo</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FwosCo" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>NAME</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
    );
    return [...xml.matchAll(/<COMPANY NAME="([^"]+)"/g)].map((m) => unescape(m[1]));
  }

  /** Vouchers between two dates that touch `ledger`. */
  async vouchers(from: string, to: string, ledger: string): Promise<TallyVoucher[]> {
    const xml = await this.post(
      `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FwosVch</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${tallyDate(from)}</SVFROMDATE><SVTODATE>${tallyDate(to)}</SVTODATE><SVCURRENTCOMPANY>${xmlEscape(this.company)}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FwosVch" ISMODIFY="No"><TYPE>Voucher</TYPE><FETCH>DATE,VOUCHERTYPENAME,VOUCHERNUMBER,NARRATION,GUID,ALLLEDGERENTRIES.LEDGERNAME,ALLLEDGERENTRIES.AMOUNT</FETCH><FILTERS>FwosHasLedger</FILTERS></COLLECTION><SYSTEM TYPE="Formulae" NAME="FwosHasLedger">NOT $$IsEmpty:$$FilterCount:AllLedgerEntries:FwosIsLedger</SYSTEM><SYSTEM TYPE="Formulae" NAME="FwosIsLedger">$LedgerName = "${xmlEscape(ledger)}"</SYSTEM></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
    );
    return blocks(xml, "VOUCHER").map((v) => ({
      date: isoDate(tag(v, "DATE")),
      type: tag(v, "VOUCHERTYPENAME"),
      number: tag(v, "VOUCHERNUMBER"),
      narration: tag(v, "NARRATION"),
      guid: tag(v, "GUID"),
      lines: blocks(v, "ALLLEDGERENTRIES.LIST").map((l) => ({ ledger: tag(l, "LEDGERNAME"), amount: Number(tag(l, "AMOUNT")) || 0 })),
    }));
  }

  /** Names of all stock items of the company. */
  async stockItems(): Promise<string[]> {
    const xml = await this.post(
      `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FwosSI</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${xmlEscape(this.company)}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FwosSI" ISMODIFY="No"><TYPE>StockItem</TYPE><FETCH>NAME</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
    );
    return [...xml.matchAll(/<STOCKITEM NAME="([^"]+)"/g)].map((m) => unescape(m[1]));
  }

  /**
   * Closing quantity of every stock item on `asOf`; with `only`, also the
   * closing value of that one item. Valuing every item makes Tally recompute
   * years of stock and freezes it for many minutes, so values are fetched
   * only for single items.
   */
  async stockBalances(from: string, asOf: string, only?: string): Promise<{ name: string; quantity: number; value: number }[]> {
    // Never fetch CLOSINGVALUE: even for one item it makes Tally revalue all stock and freezes it.
    const fetch = "NAME,CLOSINGBALANCE";
    const filter = only ? `<FILTERS>FwosOnly</FILTERS></COLLECTION><SYSTEM TYPE="Formulae" NAME="FwosOnly">$Name = "${xmlEscape(only)}"</SYSTEM>` : "</COLLECTION>";
    const xml = await this.post(
      `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FwosStock</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${tallyDate(from)}</SVFROMDATE><SVTODATE>${tallyDate(asOf)}</SVTODATE><SVCURRENTCOMPANY>${xmlEscape(this.company)}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FwosStock" ISMODIFY="No"><TYPE>StockItem</TYPE><FETCH>${fetch}</FETCH>${filter}</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
    );
    return [...xml.matchAll(/<STOCKITEM NAME="([^"]+)"[\s\S]*?<\/STOCKITEM>/g)].map((m) => ({
      name: unescape(m[1]),
      quantity: Number((/-?[\d.]+/.exec(tag(m[0], "CLOSINGBALANCE")) ?? ["0"])[0]) || 0,
      // Tally values carry the debit sign (negative); report cost as positive.
      value: Math.abs(Number(tag(m[0], "CLOSINGVALUE")) || 0),
    }));
  }

  /** A ledger's current closing balance (Tally ignores the date range here); positive = debit (the party owes us). */
  async ledgerBalance(name: string, from: string, asOf: string): Promise<number> {
    const xml = await this.post(
      `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>FwosLed</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVFROMDATE>${tallyDate(from)}</SVFROMDATE><SVTODATE>${tallyDate(asOf)}</SVTODATE><SVCURRENTCOMPANY>${xmlEscape(this.company)}</SVCURRENTCOMPANY></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="FwosLed" ISMODIFY="No"><TYPE>Ledger</TYPE><FETCH>NAME,CLOSINGBALANCE</FETCH><FILTERS>FwosIsName</FILTERS></COLLECTION><SYSTEM TYPE="Formulae" NAME="FwosIsName">$Name = "${xmlEscape(name)}"</SYSTEM></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`,
    );
    return -(Number(tag(xml, "CLOSINGBALANCE")) || 0);
  }

  /** Import masters or vouchers (the inner TALLYMESSAGE content). */
  async importData(reportName: "All Masters" | "Vouchers", messages: string): Promise<ImportResult> {
    const raw = await this.post(
      `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${reportName}</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xmlEscape(this.company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF">${messages}</TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`,
    );
    const num = (name: string) => Number(tag(raw, name)) || 0;
    return { created: num("CREATED"), altered: num("ALTERED"), errors: num("ERRORS") + num("EXCEPTIONS"), lastVchId: tag(raw, "LASTVCHID") || undefined, raw };
  }
}
