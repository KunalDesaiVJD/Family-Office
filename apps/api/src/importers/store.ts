// Writes parsed Angel statements to the office database. Every import is
// idempotent: a file already seen (same content hash) is skipped, a newer
// statement replaces the rows of the period it covers, and fills are keyed by
// exchange trade number so contract notes and SmartAPI never double count.
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  ParsedContractNote,
  ParsedLedger,
  ParsedReport,
  ParsedTaxPnl,
  ParsedTrade,
  ParsedTradeSummary,
} from "../../../../src/lib/brokerImport";
import { LEDGER_REPORTER, planLedgerFunds } from "../../../../src/lib/funds/ledgerFunds";
import type { ReportDocument } from "./reader";

const D = (n: number | undefined | null) => new Prisma.Decimal(Number.isFinite(n ?? NaN) ? (n as number) : 0);
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const ANGEL = "Angel One";

export type ImportOutcome = "imported" | "known" | "superseded" | "failed";

interface Account {
  id: string;
  tenantId: string;
}

/** Cash, F&O, commodity or currency: trade numbers are unique only within one. */
export function segmentClass(exchange: string, segment: string): string {
  const s = `${exchange} ${segment}`.toUpperCase();
  if (/MCX|NCDEX|COMM/.test(s)) return "COM";
  if (/CDS|CURR|\bCD\b/.test(s)) return "CUR";
  if (/NFO|BFO|FUT|OPT|FO\b|DERIV/.test(s)) return "FO";
  return "EQ";
}

const exchangeRoot = (exchange: string) => (/^B/i.test(exchange) ? "BSE" : /^MCX/i.test(exchange) ? "MCX" : "NSE");

/** Key of one fill, the same whether it came from a contract note or SmartAPI. */
export function fillKey(exchange: string, segment: string, tradeNo: string, orderNo = ""): string {
  return `F|${exchangeRoot(exchange)}|${segmentClass(exchange, segment)}|${tradeNo}|${orderNo.replace(/^0+/, "")}`;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+/g, " ").trim();

export class StatementStore {
  private accounts = new Map<string, Account>();

  constructor(private readonly db: PrismaClient) {}

  /** The broker account for a client code; created (unlinked) if the PC has a statement for an account not yet set up. */
  async account(clientCode: string, clientName: string): Promise<Account | null> {
    const code = clientCode.toUpperCase();
    if (!code) return null;
    const cached = this.accounts.get(code);
    if (cached) return cached;
    let row = await this.db.brokerAccount.findFirst({
      where: { clientCode: { equals: code, mode: "insensitive" } },
      select: { id: true, tenantId: true },
    });
    if (!row) {
      const tenantId = await this.defaultTenantId();
      if (!tenantId) return null;
      row = await this.db.brokerAccount.create({
        data: {
          tenantId,
          broker: ANGEL,
          clientCode: code,
          ownerName: clientName ? titleCase(clientName) : code,
          connectionStatus: "DISCONNECTED",
          externalSource: "angel-statement",
        },
        select: { id: true, tenantId: true },
      });
    }
    this.accounts.set(code, row);
    return row;
  }

  private tenantId: string | null | undefined;
  async defaultTenantId(): Promise<string | null> {
    if (this.tenantId !== undefined) return this.tenantId;
    const configured = process.env.FWOS_IMPORT_TENANT_ID;
    if (configured) return (this.tenantId = configured);
    const tenants = await this.db.tenant.findMany({ select: { id: true }, take: 2 });
    return (this.tenantId = tenants.length === 1 ? tenants[0].id : null);
  }

  /** Seen before. A file that failed is forgotten so it is tried again. */
  async isKnown(hash: string): Promise<boolean> {
    const seen = await this.db.brokerImportFile.findFirst({ where: { contentHash: hash }, select: { id: true, status: true } });
    if (!seen) return false;
    if (seen.status !== "FAILED") return true;
    await this.db.brokerImportFile.delete({ where: { id: seen.id } });
    return false;
  }

  /** Import one parsed document. */
  async importDocument(doc: ReportDocument): Promise<{ outcome: ImportOutcome; rows: number; message?: string }> {
    if (await this.isKnown(doc.hash)) {
      if (doc.report?.kind === "TAX_PNL") await this.backfillOpenHoldings(doc.report).catch(() => undefined);
      if (doc.report?.kind === "CONTRACT_NOTE") {
        const fixed = await this.refreshContractNote(doc.report, doc.hash).catch(() => false);
        if (fixed) return { outcome: "imported", rows: doc.report.trades.length, message: "Levies re-read from the contract note." };
      }
      return { outcome: "known", rows: 0 };
    }
    const report = doc.report;
    if (!report) {
      const tenantId = await this.defaultTenantId();
      if (tenantId) {
        await this.record(tenantId, null, "", inferKind(doc.name), "FAILED", doc, 0, doc.error ?? "Could not read the file.");
      }
      return { outcome: "failed", rows: 0, message: doc.error };
    }
    const account = await this.account(report.clientCode, report.clientName);
    if (!account) {
      return { outcome: "failed", rows: 0, message: `No client code found in ${doc.name}.` };
    }
    try {
      switch (report.kind) {
        case "LEDGER":
          return await this.ledger(account, report, doc);
        case "TRADE_SUMMARY":
          return await this.tradeSummary(account, report, doc);
        case "CONTRACT_NOTE":
          return await this.contractNote(account, report, doc);
        case "TAX_PNL":
          return await this.taxPnl(account, report, doc);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.record(account.tenantId, account.id, report.clientCode, report.kind, "FAILED", doc, 0, message.slice(0, 500));
      return { outcome: "failed", rows: 0, message };
    }
  }

  private record(
    tenantId: string,
    brokerAccountId: string | null,
    clientCode: string,
    kind: ParsedReport["kind"] | "SMARTAPI_TRADEBOOK",
    status: "IMPORTED" | "SUPERSEDED" | "FAILED" | "SKIPPED",
    doc: ReportDocument,
    rowCount: number,
    message?: string,
    period?: { from?: string; to?: string },
    tx: Prisma.TransactionClient | PrismaClient = this.db,
  ) {
    return tx.brokerImportFile.create({
      data: {
        tenantId,
        brokerAccountId,
        clientCode,
        kind,
        status,
        fileName: doc.name.slice(0, 300),
        sourcePath: doc.sourcePath.slice(0, 500),
        contentHash: doc.hash,
        rowCount,
        message: message ?? null,
        periodFrom: period?.from ? day(period.from) : null,
        periodTo: period?.to ? day(period.to) : null,
      },
    });
  }

  private async ledger(account: Account, r: ParsedLedger, doc: ReportDocument) {
    const books = [...new Set(r.entries.map((e) => e.book))];
    await this.db.$transaction(async (tx) => {
      const file = await this.record(
        account.tenantId, account.id, r.clientCode, "LEDGER", "IMPORTED", doc, r.entries.length,
        r.balanceBreaks ? `${r.balanceBreaks} rows whose balance did not follow from the row above.` : undefined,
        { from: r.periodFrom, to: r.periodTo }, tx,
      );
      await tx.brokerLedgerEntry.deleteMany({
        where: { brokerAccountId: account.id, book: { in: books }, entryDate: { gte: day(r.periodFrom), lte: day(r.periodTo) } },
      });
      await tx.brokerLedgerEntry.createMany({
        data: r.entries.map((e, i) => ({
          tenantId: account.tenantId,
          brokerAccountId: account.id,
          importFileId: file.id,
          book: e.book,
          entryDate: day(e.date),
          sequence: i,
          exchange: e.exchange,
          description: e.description.slice(0, 500),
          debit: D(e.debit),
          credit: D(e.credit),
          balance: D(e.balance),
          isOpening: e.isOpening,
        })),
      });
    }, { timeout: 60_000 });
    await this.ledgerFunds(account);
    return { outcome: "imported" as const, rows: r.entries.length };
  }

  /**
   * Pay-ins, payouts and quarterly settlements in the ledger go into the Funds
   * Register by themselves: a reported entry Angel confirms is marked
   * confirmed, and a movement nobody reported is added as confirmed.
   */
  async ledgerFunds(account: Account) {
    const [entries, existing] = await Promise.all([
      this.db.brokerLedgerEntry.findMany({
        where: { brokerAccountId: account.id, book: "Combined" },
        orderBy: [{ entryDate: "asc" }, { sequence: "asc" }],
        select: { entryDate: true, description: true, debit: true, credit: true, isOpening: true },
      }),
      this.db.fundTransfer.findMany({ where: { tenantId: account.tenantId, brokerAccountId: account.id } }),
    ]);
    const plan = planLedgerFunds(
      entries.map((e) => ({
        date: e.entryDate.toISOString().slice(0, 10),
        description: e.description,
        debit: Number(e.debit),
        credit: Number(e.credit),
        isOpening: e.isOpening,
      })),
      existing.map((t) => ({
        id: t.id,
        direction: t.direction,
        amount: Number(t.amount),
        transferDate: t.transferDate.toISOString().slice(0, 10),
        reference: t.reference,
        note: t.note,
      })),
    );
    if (!plan.confirm.length && !plan.create.length) return 0;
    await this.db.$transaction([
      ...plan.confirm.map((c) => {
        const prev = existing.find((t) => t.id === c.id)?.note;
        return this.db.fundTransfer.update({ where: { id: c.id }, data: { status: "CONFIRMED", note: prev ? `${prev} ${c.note}` : c.note } });
      }),
      ...(plan.create.length
        ? [
            this.db.fundTransfer.createMany({
              data: plan.create.map((c) => ({
                tenantId: account.tenantId,
                brokerAccountId: account.id,
                direction: c.direction,
                amount: D(c.amount),
                transferDate: day(c.transferDate),
                mode: c.mode,
                reference: c.reference,
                reportedById: LEDGER_REPORTER,
                status: "CONFIRMED" as const,
                note: c.note,
              })),
            }),
          ]
        : []),
    ]);
    return plan.confirm.length + plan.create.length;
  }

  /** Bring the Funds Register up to date with every ledger already imported. */
  async ledgerFundsAll(): Promise<number> {
    const accounts = await this.db.brokerAccount.findMany({ where: { ledgerEntries: { some: {} } }, select: { id: true, tenantId: true } });
    let changed = 0;
    for (const a of accounts) changed += await this.ledgerFunds(a);
    return changed;
  }

  private tradeRow(account: Account, t: ParsedTrade, source: "CONTRACT_NOTE" | "TRADE_SUMMARY", dedupeKey: string, importFileId: string) {
    return {
      tenantId: account.tenantId,
      brokerAccountId: account.id,
      importFileId,
      source,
      dedupeKey,
      tradeDate: day(t.tradeDate),
      tradeTime: t.tradeTime ?? null,
      exchange: t.exchange,
      segment: t.segment,
      product: t.product,
      symbol: t.symbol.slice(0, 120),
      scripName: t.scripName.slice(0, 200),
      isin: t.isin ?? null,
      side: t.side,
      quantity: D(t.quantity),
      price: D(t.price),
      netRate: t.netRate === undefined || Number.isNaN(t.netRate) ? null : D(t.netRate),
      value: D(Math.round(t.quantity * t.price * 100) / 100),
      brokerage: D(t.brokerage),
      otherCharges: D(t.otherCharges),
      orderNo: t.orderNo ?? null,
      tradeNo: t.tradeNo ?? null,
      settlementNo: t.settlementNo ?? null,
      contractNoteNo: t.contractNoteNo ?? null,
    };
  }

  private async tradeSummary(account: Account, r: ParsedTradeSummary, doc: ReportDocument) {
    await this.db.$transaction(async (tx) => {
      const file = await this.record(
        account.tenantId, account.id, r.clientCode, "TRADE_SUMMARY", "IMPORTED", doc, r.trades.length, undefined,
        { from: r.periodFrom, to: r.periodTo }, tx,
      );
      await tx.brokerTrade.deleteMany({
        where: { brokerAccountId: account.id, source: "TRADE_SUMMARY", tradeDate: { gte: day(r.periodFrom), lte: day(r.periodTo) } },
      });
      await tx.brokerTrade.createMany({
        data: r.trades.map((t, i) =>
          this.tradeRow(account, t, "TRADE_SUMMARY", `S|${t.tradeDate}|${t.segment}|${t.symbol}|${t.side}|${i}`, file.id),
        ),
      });
    }, { timeout: 60_000 });
    return { outcome: "imported" as const, rows: r.trades.length };
  }

  private async contractNote(account: Account, r: ParsedContractNote, doc: ReportDocument) {
    await this.db.$transaction(async (tx) => {
      const file = await this.record(
        account.tenantId, account.id, r.clientCode, "CONTRACT_NOTE", "IMPORTED", doc, r.trades.length,
        `Contract note ${r.contractNoteNo}`, { from: r.tradeDate, to: r.tradeDate }, tx,
      );
      await this.writeContractNote(tx, account, r, file.id);
    }, { timeout: 60_000 });
    return { outcome: "imported" as const, rows: r.trades.length };
  }

  private async writeContractNote(tx: Prisma.TransactionClient, account: Account, r: ParsedContractNote, fileId: string) {
    for (const o of r.obligations) {
      const exchangeKey = o.exchange.toUpperCase();
      const own = r.trades.filter((t) => `${t.exchange}-${t.segment}`.replace(/\s+/g, "") === exchangeKey.replace(/\s+/g, ""));
      const data = {
        tenantId: account.tenantId,
        brokerAccountId: account.id,
        importFileId: fileId,
        contractNoteNo: r.contractNoteNo,
        exchange: exchangeKey,
        tradeDate: day(r.tradeDate),
        settlementDate: r.settlementDate ? day(r.settlementDate) : null,
        payInPayOut: D(o.payInPayOut),
        brokerage: D(own.reduce((s, t) => s + t.brokerage, 0)),
        stt: D(o.stt),
        gst: D(o.cgst + o.sgst + o.igst),
        exchangeCharges: D(o.exchangeCharges),
        sebiFees: D(o.sebiFees),
        stampDuty: D(o.stampDuty),
        otherCharges: D(o.ipfCharges + o.otherCharges),
        tradeCount: own.length,
      };
      await tx.contractNote.upsert({
        where: { brokerAccountId_contractNoteNo_exchange: { brokerAccountId: account.id, contractNoteNo: r.contractNoteNo, exchange: exchangeKey } },
        create: data,
        update: data,
      });
    }
    for (const t of r.trades) {
      const key = fillKey(t.exchange, t.segment, t.tradeNo ?? "", t.orderNo);
      const row = this.tradeRow(account, t, "CONTRACT_NOTE", key, fileId);
      // A fill SmartAPI stored first gets the contract note's charges and ISIN.
      await tx.brokerTrade.upsert({
        where: { brokerAccountId_dedupeKey: { brokerAccountId: account.id, dedupeKey: key } },
        create: row,
        update: row,
      });
    }
  }

  /**
   * A contract note imported before the levy columns were read correctly
   * (exchange charges, SEBI fees, stamp duty and the net amount had shifted
   * one column): rewrite its levies and its trades' charges from the file.
   */
  private async refreshContractNote(r: ParsedContractNote, hash: string): Promise<boolean> {
    const account = await this.account(r.clientCode, r.clientName);
    if (!account) return false;
    const file = await this.db.brokerImportFile.findFirst({ where: { contentHash: hash, status: "IMPORTED", brokerAccountId: account.id }, select: { id: true } });
    if (!file) return false;
    const stored = await this.db.contractNote.findMany({ where: { brokerAccountId: account.id, contractNoteNo: r.contractNoteNo } });
    const close = (a: Prisma.Decimal, b: number) => Math.abs(Number(a) - b) < 0.005;
    const same =
      stored.length === r.obligations.length &&
      r.obligations.every((o) => {
        const c = stored.find((x) => x.exchange === o.exchange.toUpperCase());
        return c && close(c.exchangeCharges, o.exchangeCharges) && close(c.sebiFees, o.sebiFees) && close(c.stampDuty, o.stampDuty) && close(c.otherCharges, o.ipfCharges + o.otherCharges);
      });
    if (same) return false;
    await this.db.$transaction((tx) => this.writeContractNote(tx, account, r, file.id), { timeout: 60_000 });
    return true;
  }

  private async taxPnl(account: Account, r: ParsedTaxPnl, doc: ReportDocument) {
    const existing = await this.db.brokerPnlStatement.findUnique({
      where: { brokerAccountId_financialYear: { brokerAccountId: account.id, financialYear: r.financialYear } },
    });
    if (existing && existing.periodTo > day(r.periodTo)) {
      await this.record(account.tenantId, account.id, r.clientCode, "TAX_PNL", "SUPERSEDED", doc, 0,
        "A later statement for this year is already imported.", { from: r.periodFrom, to: r.periodTo });
      return { outcome: "superseded" as const, rows: 0 };
    }
    await this.db.$transaction(async (tx) => {
      const file = await this.record(
        account.tenantId, account.id, r.clientCode, "TAX_PNL", "IMPORTED", doc, r.realised.length + r.dividends.length, undefined,
        { from: r.periodFrom, to: r.periodTo }, tx,
      );
      if (existing) await tx.brokerPnlStatement.delete({ where: { id: existing.id } });
      const statement = await tx.brokerPnlStatement.create({
        data: {
          tenantId: account.tenantId,
          brokerAccountId: account.id,
          importFileId: file.id,
          financialYear: r.financialYear,
          periodFrom: day(r.periodFrom),
          periodTo: day(r.periodTo),
          summary: r.summary,
        },
      });
      await tx.brokerRealisedPnl.createMany({
        data: r.realised.map((x) => ({
          tenantId: account.tenantId,
          brokerAccountId: account.id,
          statementId: statement.id,
          category: x.category,
          section: x.section.slice(0, 120),
          isin: x.isin ?? null,
          symbol: x.symbol.slice(0, 120),
          quantity: D(x.quantity),
          buyDate: x.buyDate ? day(x.buyDate) : null,
          sellDate: x.sellDate ? day(x.sellDate) : null,
          buyValue: D(x.buyValue),
          sellValue: D(x.sellValue),
          charges: D(x.charges),
          stt: D(x.stt),
          netPnl: D(x.netPnl),
          longTerm: D(x.longTerm),
          shortTerm: D(x.shortTerm),
          purchaseType: x.purchaseType ?? null,
          raw: x.raw,
        })),
      });
      await tx.brokerOpenHolding.createMany({ data: this.openHoldingData(account, statement.id, r) });
      await tx.brokerDividend.createMany({
        data: r.dividends.map((d) => ({
          tenantId: account.tenantId,
          brokerAccountId: account.id,
          statementId: statement.id,
          isin: d.isin ?? null,
          symbol: d.symbol.slice(0, 120),
          exDate: day(d.date),
          quantity: D(d.quantity),
          rate: D(d.rate),
          amount: D(d.amount),
        })),
      });
    }, { timeout: 60_000 });
    return { outcome: "imported" as const, rows: r.realised.length + r.dividends.length };
  }
  private openHoldingData(account: { id: string; tenantId: string }, statementId: string, r: ParsedTaxPnl) {
    return (r.openHoldings ?? []).filter((h) => h.asOf).map((h) => ({
      tenantId: account.tenantId,
      brokerAccountId: account.id,
      statementId,
      asOf: day(h.asOf),
      isin: h.isin ?? null,
      symbol: h.symbol.slice(0, 120),
      quantity: D(h.quantity),
      avgBuyPrice: D(h.avgBuyPrice),
      buyValue: D(h.buyValue),
      closingRate: D(h.closingRate),
      stUnrealised: D(h.stUnrealised),
      ltUnrealised: D(h.ltUnrealised),
      ltQty: D(h.ltQty),
      stQty: D(h.stQty),
    }));
  }

  /** Statements imported before open holdings were read: add them from the same file once. */
  private async backfillOpenHoldings(r: ParsedTaxPnl): Promise<void> {
    if (!r.openHoldings?.length) return;
    const account = await this.account(r.clientCode, r.clientName);
    if (!account) return;
    const statement = await this.db.brokerPnlStatement.findUnique({
      where: { brokerAccountId_financialYear: { brokerAccountId: account.id, financialYear: r.financialYear } },
      select: { id: true, periodTo: true, _count: { select: { openHoldings: true } } },
    });
    if (!statement || statement._count.openHoldings > 0) return;
    if (statement.periodTo.toISOString().slice(0, 10) !== r.periodTo) return;
    await this.db.brokerOpenHolding.createMany({ data: this.openHoldingData(account, statement.id, r) });
  }
}

function inferKind(name: string): ParsedReport["kind"] {
  if (/contract-note|CN_/i.test(name)) return "CONTRACT_NOTE";
  if (/ledger/i.test(name)) return "LEDGER";
  if (/taxpnl|\.xlsx$/i.test(name)) return "TAX_PNL";
  return "TRADE_SUMMARY";
}
