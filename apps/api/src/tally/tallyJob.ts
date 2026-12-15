// Engine job: keeps Tally in step with Angel One for every linked Tally company.
//   1. Read Tally (broker ledger vouchers, stock quantities, broker balance).
//   2. Plan vouchers from Angel's data in the database (trade report, contract
//      notes, live trade book, ledger, approved bonus/split) and queue them.
//   3. Post approved vouchers (or every voucher when the company is on
//      auto-post; bonus and split always wait for approval).
//   4. Match Angel with Tally (trade days, charges, funds, balance, holdings)
//      and store the results for the Tally Sync screen and the
//      Reconciliation Centre.
// Tally is single-threaded: queries are kept light, and a company that is
// not open in Tally is skipped.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";
import {
  planVouchers,
  findExisting,
  brokerEffect,
  resolveItem,
  stockItemXml,
  tradeDays,
  voucherXml,
  r2,
  type AngelLedgerRow,
  type AngelObligation,
  type AngelTrade,
  type CompanyLink,
  type CorporateAction,
  type PlannedVoucher,
} from "./angelTallySync";
import { latestHoldingReport } from "../importers/holdingReport";
import { importDirs } from "../importers/watcher";
import { matchAll } from "./matcher";
import { TallyClient } from "./tallyClient";

const ROOT = process.env.FWOS_ROOT ?? "F:\\Family Office";
const TALLY_URL = process.env.FWOS_TALLY_URL ?? "http://localhost:9000";
type Log = (message: string) => void;

const D = (n: number) => new Prisma.Decimal(n.toFixed(2));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const num = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? 0 : Number(d));

function istToday(): { date: string; minutes: number } {
  const now = new Date(Date.now() + 330 * 60_000);
  return { date: isoDay(now), minutes: now.getUTCHours() * 60 + now.getUTCMinutes() };
}

function fyStart(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/**
 * First run: link Tally companies from config\fwos-tally-sync.json (written
 * when the sync was set up), with its stock item map. Later changes are made
 * in the portal; the file is not read again for a linked company.
 */
async function bootstrap(db: PrismaClient, log: Log): Promise<void> {
  const file = path.join(ROOT, "config", "fwos-tally-sync.json");
  if (!existsSync(file)) return;
  let cfg: { syncFrom?: string; accounts?: { clientCode: string; company: string; brokerLedger?: string; investmentLedger?: string; chargesLedger?: string; bankLedger?: string; unit?: string; stockItems?: Record<string, string> }[] };
  try {
    cfg = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    log(`Tally sync: cannot read ${file}: ${error instanceof Error ? error.message : error}`);
    return;
  }
  for (const a of cfg.accounts ?? []) {
    const account = await db.brokerAccount.findFirst({ where: { clientCode: a.clientCode } });
    if (!account) continue;
    let company = await db.tallyCompany.findFirst({ where: { tenantId: account.tenantId, companyName: a.company } });
    if (company?.brokerAccountId) continue;
    const data = {
      brokerAccountId: account.id,
      brokerLedger: a.brokerLedger ?? "Angel Broking Pvt Ltd",
      investmentLedger: a.investmentLedger ?? "Share Investments",
      chargesLedger: a.chargesLedger ?? "Demat Charges",
      bankLedger: a.bankLedger ?? null,
      stockUnit: a.unit ?? "nos",
      postFrom: cfg.syncFrom ? new Date(`${cfg.syncFrom}T00:00:00Z`) : null,
    };
    company = company
      ? await db.tallyCompany.update({ where: { id: company.id }, data })
      : await db.tallyCompany.create({
          data: { tenantId: account.tenantId, entityId: null, companyName: a.company, financialYear: `FY ${fyStart(istToday().date).slice(0, 4)}-${(Number(fyStart(istToday().date).slice(2, 4)) + 1).toString().padStart(2, "0")}`, externalSource: "tally", ...data },
        });
    await db.tallyItemMap.createMany({
      data: Object.entries(a.stockItems ?? {}).map(([angelKey, itemName]) => ({ tenantId: account.tenantId, tallyCompanyId: company!.id, angelKey, itemName })),
      skipDuplicates: true,
    });
    log(`Tally sync: linked Tally company "${a.company}" to Angel ${a.clientCode}.`);
  }
}

export async function runTallyJob(db: PrismaClient, log: Log): Promise<void> {
  await bootstrap(db, log);
  const companies = await db.tallyCompany.findMany({ where: { brokerAccountId: { not: null } } });
  if (companies.length === 0) return;

  let open: string[] | null = null;
  try {
    open = await new TallyClient(TALLY_URL, "").openCompanies();
  } catch {
    open = null;
  }
  for (const company of companies) {
    if (!open || !open.includes(company.companyName)) {
      if (company.tallyOnline) await db.tallyCompany.update({ where: { id: company.id }, data: { tallyOnline: false } });
      continue;
    }
    try {
      await syncCompany(db, company, log);
    } catch (error) {
      log(`Tally sync for ${company.companyName} failed: ${error instanceof Error ? error.message : error}`);
      await db.tallyCompany.update({ where: { id: company.id }, data: { syncState: "ERROR", tallyOnline: true } });
    }
  }
}

type Company = Awaited<ReturnType<PrismaClient["tallyCompany"]["findMany"]>>[number];

async function syncCompany(db: PrismaClient, company: Company, log: Log): Promise<void> {
  const tally = new TallyClient(TALLY_URL, company.companyName);
  const today = istToday();
  const from = fyStart(today.date);
  const accountId = company.brokerAccountId!;
  const account = await db.brokerAccount.findUniqueOrThrow({ where: { id: accountId } });
  const maps = await db.tallyItemMap.findMany({ where: { tallyCompanyId: company.id } });
  const link: CompanyLink = {
    clientCode: account.clientCode,
    brokerLedger: company.brokerLedger,
    investmentLedger: company.investmentLedger,
    chargesLedger: company.chargesLedger,
    bankLedger: company.bankLedger,
    unit: company.stockUnit,
    itemMap: Object.fromEntries(maps.map((m) => [m.angelKey, m.itemName])),
  };
  const postFrom = company.postFrom ? isoDay(company.postFrom) : today.date;

  // ---- Angel data ----
  const fromDate = new Date(`${from}T00:00:00Z`);
  const trades: AngelTrade[] = (
    await db.brokerTrade.findMany({ where: { brokerAccountId: accountId, tradeDate: { gte: fromDate } }, orderBy: [{ tradeDate: "asc" }, { id: "asc" }] })
  ).map((t) => ({
    tradeDate: isoDay(t.tradeDate),
    source: t.source,
    exchange: t.exchange,
    segment: t.segment,
    product: t.product,
    symbol: t.symbol,
    scripName: t.scripName,
    isin: t.isin,
    side: t.side === "SELL" ? "SELL" : "BUY",
    quantity: num(t.quantity),
    price: num(t.price),
    netRate: t.netRate === null ? null : num(t.netRate),
    brokerage: num(t.brokerage),
    otherCharges: num(t.otherCharges),
  }));
  const obligations: AngelObligation[] = (await db.contractNote.findMany({ where: { brokerAccountId: accountId, tradeDate: { gte: fromDate } } })).map((c) => ({
    tradeDate: isoDay(c.tradeDate),
    payInPayOut: num(c.payInPayOut),
    levies: num(c.stt) + num(c.gst) + num(c.exchangeCharges) + num(c.sebiFees) + num(c.stampDuty),
  }));
  const ledgerRows = await db.brokerLedgerEntry.findMany({
    where: { brokerAccountId: accountId, book: "Combined", entryDate: { gte: fromDate } },
    orderBy: [{ entryDate: "asc" }, { sequence: "asc" }],
  });
  const ledger: AngelLedgerRow[] = ledgerRows
    .filter((e) => !e.isOpening)
    .map((e) => ({ date: isoDay(e.entryDate), description: e.description, debit: num(e.debit), credit: num(e.credit), balance: num(e.balance) }));
  const corporate: CorporateAction[] = (
    await db.corporateActionProposal.findMany({ where: { tenantId: company.tenantId, status: { in: ["APPROVED", "APPLIED"] }, exDate: { gte: fromDate } } })
  ).map((c) => ({ id: c.id, symbol: c.symbol, isin: c.isin, kind: c.kind, ratioFrom: c.ratioFrom, ratioTo: c.ratioTo, exDate: isoDay(c.exDate) }));
  // Angel holdings: the live snapshot (members logged in to Angel's API) or the
  // open holdings of Angel's latest tax P&L statement, whichever is newer.
  const lastSnap = await db.holdingSnapshot.findFirst({ where: { brokerAccountId: accountId }, orderBy: { asOf: "desc" } });
  const statement = await db.brokerPnlStatement.findFirst({
    where: { brokerAccountId: accountId },
    orderBy: { periodTo: "desc" },
    include: { openHoldings: true, realised: { select: { shortTerm: true, longTerm: true, netPnl: true } } },
  });
  const snapDay = lastSnap ? isoDay(new Date(lastSnap.asOf.getTime() + 330 * 60_000)) : null;
  const statementDay = statement ? isoDay(statement.periodTo) : null;
  const useStatement = statement && statement.openHoldings.length > 0 && (!snapDay || (statementDay ?? "") >= snapDay);
  let holdings: { symbol: string; isin: string | null; quantity: number; name?: string }[] = useStatement
    ? statement!.openHoldings.map((h) => ({ symbol: h.symbol, isin: h.isin, quantity: num(h.quantity) }))
    : lastSnap
      ? (
          await db.holdingSnapshot.findMany({
            where: { brokerAccountId: accountId, asOf: { gte: new Date(lastSnap.asOf.getTime() - 60_000) } },
            include: { instrument: { select: { symbol: true, isin: true } } },
          })
        ).map((h) => ({ symbol: h.instrument.symbol, isin: h.instrument.isin, quantity: num(h.quantity) }))
      : [];
  let holdingsAsOf = useStatement ? statementDay : snapDay;
  // Angel's DP holding report in the member's folder, when it is the newest source.
  const report = await latestHoldingReport(importDirs(), account.clientCode);
  if (report && (!holdingsAsOf || report.asOf >= holdingsAsOf)) {
    const isins = report.rows.map((r) => r.isin);
    const symbols = new Map(
      (await db.instrument.findMany({ where: { isin: { in: isins } }, select: { isin: true, symbol: true } })).map((i) => [i.isin!, i.symbol.replace(/-EQ$|-BE$/, "")]),
    );
    holdings = report.rows
      .filter((r) => r.quantity > 0)
      .map((r) => ({ symbol: symbols.get(r.isin) ?? r.name.split(/[\s-]/)[0], isin: r.isin, quantity: r.quantity, name: r.name }));
    holdingsAsOf = report.asOf;
  }
  const cost = new Map((statement?.openHoldings ?? []).map((h) => [h.symbol.replace(/-EQ$|-BE$/, ""), { quantity: num(h.quantity), value: num(h.buyValue) }]));
  const ledgerFiles = await db.brokerImportFile.findMany({ where: { brokerAccountId: accountId, kind: { in: ["LEDGER", "TRADE_SUMMARY", "CONTRACT_NOTE"] }, status: "IMPORTED" }, select: { periodTo: true } });
  const angelDataTo = ledgerFiles.reduce<string | null>((m, f) => (f.periodTo && (!m || isoDay(f.periodTo) > m) ? isoDay(f.periodTo) : m), null);

  // ---- Tally data (light queries) ----
  const vouchers = await tally.vouchers(from, today.date, link.brokerLedger);
  const stock = await tally.stockBalances(from, today.date);
  const existingItems = stock.map((s) => s.name);
  const brokerBalance = await tally.ledgerBalance(link.brokerLedger, from, today.date);

  // ---- plan and queue ----
  // Live fills count once the day's trading is over (after 16:00 IST).
  const closedBefore = today.minutes >= 16 * 60 ? addDays(today.date, 1) : today.date;
  const days = tradeDays(trades, obligations, closedBefore);
  // Bonus/split: quantity from Tally, cost from Angel's statement. (Asking Tally
  // for a stock value makes it revalue every item and freezes it.)
  const stockOn = new Map<string, { quantity: number; value: number }>();
  for (const ca of corporate) {
    if (ca.exDate < postFrom) continue;
    const { item } = resolveItem(link, { symbol: ca.symbol, isin: ca.isin, scripName: ca.symbol }, existingItems);
    const qty = stock.find((s) => s.name === item)?.quantity ?? 0;
    const angel = cost.get(ca.symbol.replace(/-EQ$|-BE$/, ""));
    const value = angel && angel.quantity > 0 ? (angel.value / angel.quantity) * qty : 0;
    if (qty > 0) stockOn.set(`${item}|${ca.exDate}`, { quantity: qty, value });
  }  const { vouchers: planned, newItems } = planVouchers({
    link,
    postFrom,
    days,
    ledger,
    corporateActions: corporate,
    stockBefore: (item, date) => stockOn.get(`${item}|${date}`),
    existingItems,
  });

  const queued = await db.tallyPosting.findMany({ where: { tallyCompanyId: company.id } });
  const byKey = new Map(queued.map((q) => [q.key, q]));
  for (const v of planned) {
    const hit = findExisting(v, link, vouchers);
    const prev = byKey.get(v.key);
    const data = {
      kind: v.kind,
      voucherDate: new Date(`${v.date}T00:00:00Z`),
      voucherType: v.voucherType,
      amount: D(v.amount),
      angelAmount: D(v.angelAmount),
      lines: v.lines as unknown as Prisma.InputJsonValue,
      source: v.source,
      estimated: v.estimated,
    };
    if (hit) {
      if (!prev) await db.tallyPosting.create({ data: { tenantId: company.tenantId, tallyCompanyId: company.id, key: v.key, ...data, status: "IN_TALLY", tallyVoucher: `${hit.type} ${hit.number}` } });
      else if (prev.status !== "POSTED" && prev.status !== "IN_TALLY")
        await db.tallyPosting.update({ where: { id: prev.id }, data: { status: prev.status === "REJECTED" ? "REJECTED" : "IN_TALLY", tallyVoucher: `${hit.type} ${hit.number}` } });
      continue;
    }
    if (!prev) await db.tallyPosting.create({ data: { tenantId: company.tenantId, tallyCompanyId: company.id, key: v.key, ...data } });
    else if (prev.status === "PENDING" || prev.status === "FAILED") {
      // A better source (contract note after live fills) replaces the draft; a changed draft needs approving again.
      const changed = num(prev.amount) !== v.amount || JSON.stringify(prev.lines) !== JSON.stringify(v.lines);
      await db.tallyPosting.update({ where: { id: prev.id }, data: { ...data, ...(changed ? { status: "PENDING", error: null } : {}) } });
    } else if (prev.status === "APPROVED" && (num(prev.amount) !== v.amount || JSON.stringify(prev.lines) !== JSON.stringify(v.lines))) {
      await db.tallyPosting.update({ where: { id: prev.id }, data: { ...data, status: "PENDING", approvedAt: null, approvedById: null } });
    }
  }

  // ---- post ----
  const ready = await db.tallyPosting.findMany({
    where: {
      tallyCompanyId: company.id,
      OR: [{ status: "APPROVED" }, ...(company.autoPost ? [{ status: "PENDING" as const, kind: { in: ["TRADES", "CHARGES", "FUNDS_IN", "FUNDS_OUT"] as ("TRADES" | "CHARGES" | "FUNDS_IN" | "FUNDS_OUT")[] } }] : [])],
    },
    orderBy: [{ voucherDate: "asc" }, { key: "asc" }],
  });
  if (ready.length) {
    const lineItems = new Set(ready.flatMap((p) => (p.lines as unknown as { item: string }[]).map((l) => l.item)));
    const create = newItems.filter((n) => lineItems.has(n) && !existingItems.includes(n));
    if (create.length) {
      const res = await tally.importData("All Masters", create.map((n) => stockItemXml(n, link.unit)).join(""));
      log(`Tally sync ${company.companyName}: created stock items ${create.join(", ")} (created ${res.created}, errors ${res.errors}).`);
    }
    for (const p of ready) {
      const v: PlannedVoucher = {
        key: p.key,
        kind: p.kind,
        date: isoDay(p.voucherDate),
        voucherType: p.voucherType as PlannedVoucher["voucherType"],
        amount: num(p.amount),
        angelAmount: num(p.angelAmount),
        lines: p.lines as unknown as PlannedVoucher["lines"],
        narration: p.kind === "FUNDS_IN" ? "ANGEL ONE LTD" : p.kind === "BONUS" ? "Bonus" : p.kind === "SPLIT" ? "Split" : "",
        source: p.source,
        estimated: p.estimated,
      };
      const res = await tally.importData("Vouchers", voucherXml(v, link));
      const ok = res.created === 1 && !res.errors;
      await db.tallyPosting.update({
        where: { id: p.id },
        data: ok
          ? { status: "POSTED", postedAt: new Date(), error: null, tallyVoucher: res.lastVchId ? `${p.voucherType} (id ${res.lastVchId})` : p.voucherType }
          : { status: "FAILED", error: (/<LINEERROR>([\s\S]*?)<\/LINEERROR>/.exec(res.raw)?.[1] ?? res.raw).slice(0, 500) },
      });
      log(`Tally sync ${company.companyName}: ${ok ? "posted" : "could not post"} ${p.key} (${p.voucherType}, ${num(p.amount)}).`);
      if (!ok) break;
    }
  }

  // ---- match ----
  const after = ready.length ? await tally.vouchers(from, today.date, link.brokerLedger) : vouchers;
  const stockNow = ready.length ? await tally.stockBalances(from, today.date) : stock;
  const balanceNow = ready.length ? await tally.ledgerBalance(link.brokerLedger, from, today.date) : brokerBalance;
  const lastLedger = [...ledgerRows].reverse().find((e) => e.book === "Combined");
  let balance: { date: string; angel: number; tally: number } | null = null;
  if (lastLedger) {
    const date = isoDay(lastLedger.entryDate);
    // Tally reports only the current closing balance whatever the date asked,
    // so wind back the broker entries dated after Angel's statement date.
    const later = after.filter((v) => v.date > date).reduce((s, v) => s + brokerEffect(v, link.brokerLedger), 0);
    balance = { date, angel: num(lastLedger.balance), tally: r2(balanceNow - later) };
  }
  const pending = await db.tallyPosting.findMany({ where: { tallyCompanyId: company.id, status: { in: ["PENDING", "APPROVED", "FAILED"] } }, select: { key: true } });
  const checks = matchAll({
    link,
    from,
    days,
    ledger,
    angelDataTo,
    tally: after,
    holdings,
    holdingsAsOf,
    tallyStock: stockNow,
    existingItems: stockNow.map((s) => s.name),
    corporateActions: corporate,
    pendingKeys: new Set(pending.map((p) => p.key)),
    balance,
  });

  // Angel's realised P&L for the year (after charges), shown beside the checks.
  if (statement) {
    const st = statement.realised.reduce((s, r) => s + num(r.shortTerm), 0);
    const lt = statement.realised.reduce((s, r) => s + num(r.longTerm), 0);
    const net = statement.realised.reduce((s, r) => s + num(r.netPnl), 0);
    const why = "Angel's tax P&L statement for the year to this date. Tally's figure comes from its stock valuation, which is not read automatically because it freezes Tally.";
    for (const [k, label, v] of [["ST", "Realised short-term gain", st], ["LT", "Realised long-term gain", lt], ["NET", "Realised P&L after charges", net]] as const)
      checks.push({ area: "PNL", key: `${link.clientCode}:PNL:${k}`, date: statementDay, label, angelValue: r2(v), tallyValue: null, difference: null, status: "WAITING", reason: why });
  }
  const asOf = new Date();
  await db.$transaction(
    async (tx) => {
      await tx.tallyCheck.deleteMany({ where: { tallyCompanyId: company.id } });
      await tx.tallyCheck.createMany({
        data: checks.map((c) => ({
          tenantId: company.tenantId,
          tallyCompanyId: company.id,
          area: c.area,
          key: c.key,
          checkDate: c.date ? new Date(`${c.date}T00:00:00Z`) : null,
          label: c.label.slice(0, 300),
          angelValue: c.angelValue === null ? null : new Prisma.Decimal(c.angelValue),
          tallyValue: c.tallyValue === null ? null : new Prisma.Decimal(c.tallyValue),
          difference: c.difference === null ? null : new Prisma.Decimal(c.difference),
          status: c.status,
          reason: c.reason,
          asOf,
        })),
        skipDuplicates: true,
      });
      await tx.tallyStockBalance.deleteMany({ where: { tallyCompanyId: company.id } });
      await tx.tallyStockBalance.createMany({
        data: stockNow.filter((s) => Math.abs(s.quantity) > 0.0001).map((s) => ({ tenantId: company.tenantId, tallyCompanyId: company.id, itemName: s.name, quantity: new Prisma.Decimal(s.quantity), value: D(s.value), asOf })),
        skipDuplicates: true,
      });
      // Mirror differences into the Reconciliation Centre.
      await tx.reconciliationException.deleteMany({ where: { tenantId: company.tenantId, source: "Tally", externalSource: `tally:${company.id}` } });
      await tx.reconciliationException.createMany({
        data: checks
          .filter((c) => c.status === "DIFFERENCE")
          .map((c) => ({
            tenantId: company.tenantId,
            source: "Tally",
            description: `${company.companyName}: ${c.label}. ${c.reason ?? ""}`.trim().slice(0, 500),
            severity: c.area === "BALANCE" || c.area === "HOLDING" ? ("HIGH" as const) : ("MEDIUM" as const),
            amount: new Prisma.Decimal(r2(c.difference ?? (c.tallyValue ?? 0) - (c.angelValue ?? 0))),
            externalSource: `tally:${company.id}`,
            externalId: c.key,
          })),
      });
      await tx.tallyCompany.update({
        where: { id: company.id },
        data: {
          tallyOnline: true,
          syncState: checks.some((c) => c.status === "DIFFERENCE") ? "PENDING" : "SYNCED",
          lastSyncedAt: asOf,
          brokerBalance: D(balanceNow),
          closingBalance: D(balanceNow),
          ledgerCount: after.length,
          angelBalance: balance ? D(balance.angel) : null,
          angelBalanceDate: balance ? new Date(`${balance.date}T00:00:00Z`) : null,
          brokerBalanceOnAngelDate: balance ? D(balance.tally) : null,
        },
      });
    },
    { timeout: 60_000 },
  );
  writeReport(account.clientCode, checks);  const diffs = checks.filter((c) => c.status === "DIFFERENCE").length;
  if (ready.length || diffs) log(`Tally sync ${company.companyName}: ${checks.length} checks, ${diffs} differences, ${ready.length} posted or tried.`);
}

function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Daily file of every check, for the records: Reports\Tally Reconciliation\fwos-tally-recon-<code>-yyyymmdd.csv. */
function writeReport(clientCode: string, checks: ReturnType<typeof matchAll>): void {
  try {
    const dir = path.join(ROOT, "Reports", "Tally Reconciliation");
    mkdirSync(dir, { recursive: true });
    const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const rows = [
      "Status,Area,Date,Item,Angel,Tally,Difference,Why",
      ...checks
        .slice()
        .sort((a, b) => (a.status === b.status ? (a.date ?? "").localeCompare(b.date ?? "") : a.status === "DIFFERENCE" ? -1 : b.status === "DIFFERENCE" ? 1 : a.status.localeCompare(b.status)))
        .map((c) => [c.status, c.area, c.date, c.label, c.angelValue, c.tallyValue, c.difference, c.reason].map(q).join(",")),
    ];
    writeFileSync(path.join(dir, `fwos-tally-recon-${clientCode.toLowerCase()}-${istToday().date.replace(/-/g, "")}.csv`), rows.join("\r\n"), "utf8");
  } catch {
    // The report is a convenience copy; the portal has the same checks.
  }
}
