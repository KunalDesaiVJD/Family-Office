// Angel One -> Tally voucher sync, in the books' own pattern (learned from the
// Dixita Kunal Desai company, FY 2026-27):
//
// * One Journal per trade date. "Share Investments" carries one stock line per
//   scrip: quantity, rate = amount / quantity, amount = Angel's per-scrip
//   grand total (brokerage, STT and levies included) rounded to the rupee.
//   Buys debit the investment ledger, sells credit it; the broker ledger
//   ("Angel Broking Pvt Ltd") takes the net.
// * DP charges and account maintenance: Journal, Dr "Demat Charges", Cr broker.
// * Funds added to Angel: Payment, Dr broker, Cr bank. Funds withdrawn: Receipt.
//
// Sources are the Angel statements in the watched folders (date-wise trade
// report, contract notes, combined ledger). The trade report gives the exact
// per-scrip grand totals; for days it does not cover yet, the contract note's
// day levies are spread over its scrips so the day still ties to Angel.
//
// Nothing is posted twice: a day is skipped when Tally already has a matching
// voucher (posted by hand or by an earlier run), and every voucher this sync
// posts carries its key in the narration. Every run appends to
// logs\fwos-tally-sync-yyyymmdd.log. Mode "preview" (default) posts nothing.
//
//   npx tsx apps/api/src/tally/angelTallySync.ts [--config <file>] [--mode preview|post]
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ParsedContractNote, ParsedLedger, ParsedTrade, ParsedTradeSummary } from "../../../../src/lib/brokerImport";
import { listSourceFiles, readSourceFile } from "../importers/reader";
import { TallyClient, tallyDate, xmlEscape, type TallyVoucher } from "./tallyClient";

const ROOT = process.env.FWOS_ROOT ?? "F:\\Family Office";

export interface AccountConfig {
  clientCode: string;
  company: string;
  brokerLedger: string;
  investmentLedger: string;
  chargesLedger: string;
  bankLedger: string;
  /** Group for new stock items ("Primary" = none). */
  stockGroup: string;
  unit: string;
  sourceDirs: string[];
  /** Angel symbol, BSE code or ISIN -> Tally stock item name. */
  stockItems: Record<string, string>;
}

export interface SyncConfig {
  mode: "preview" | "post";
  tallyUrl: string;
  /** First date the sync may post (earlier days are left to the books). */
  syncFrom: string;
  accounts: AccountConfig[];
}

export type VoucherKind = "TRADES" | "CHARGES" | "FUNDS_IN" | "FUNDS_OUT";

export interface StockLine {
  item: string;
  symbol: string;
  side: "BUY" | "SELL";
  quantity: number;
  /** Rupees, rounded; always positive. */
  amount: number;
}

export interface PlannedVoucher {
  key: string;
  kind: VoucherKind;
  date: string;
  voucherType: "Journal" | "Payment" | "Receipt";
  /** Broker ledger effect: positive = broker owes the client more (Dr broker). */
  brokerAmount: number;
  stock: StockLine[];
  narration: string;
  source: string;
  /** Angel's own figure before rounding, for the log. */
  angelAmount: number;
}

const r0 = (n: number) => Math.round(n);
const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toUpperCase().replace(/LIMITED|LTD|\(DELIVERY\)|[^A-Z0-9]/g, "");

// ---------- trades ----------

interface ScripTotal {
  symbol: string;
  scripName: string;
  isin?: string;
  side: "BUY" | "SELL";
  quantity: number;
  /** Signed: + receivable (sell), - payable (buy). */
  total: number;
}

function mergeScrips(rows: ScripTotal[]): ScripTotal[] {
  const map = new Map<string, ScripTotal>();
  for (const r of rows) {
    const k = `${r.symbol}|${r.side}`;
    const m = map.get(k);
    if (m) {
      m.quantity += r.quantity;
      m.total += r.total;
    } else map.set(k, { ...r });
  }
  return [...map.values()];
}

/** Trade-report rows: grand total = value -/+ brokerage and levies. */
function fromTradeSummary(trades: ParsedTrade[]): ScripTotal[] {
  return trades.map((t) => {
    const value = t.quantity * t.price;
    const costs = t.brokerage + t.otherCharges;
    return {
      symbol: t.symbol,
      scripName: t.scripName,
      isin: t.isin,
      side: t.side,
      quantity: t.quantity,
      total: t.side === "BUY" ? -(value + costs) : value - costs,
    };
  });
}

/** Contract note net obligation of one exchange segment (signed, + receivable). */
function obligationNet(o: ParsedContractNote["obligations"][number]): number {
  const net = o.otherCharges;
  if (Math.sign(net) === Math.sign(o.payInPayOut) && Math.abs(net - o.payInPayOut) < Math.abs(o.payInPayOut) * 0.02 + 50) return net;
  return o.payInPayOut - (o.stt + o.cgst + o.sgst + o.igst + o.exchangeCharges + o.sebiFees + o.stampDuty + o.ipfCharges);
}

/** Contract note: spread the day's levies over scrips so the day ties to Angel. */
function fromContractNote(cn: ParsedContractNote): ScripTotal[] {
  const rows = cn.trades.map((t) => {
    const after = t.netRate !== undefined && t.netRate > 0 ? t.netRate : t.price;
    const value = t.quantity * after;
    const gross = t.quantity * t.price;
    // Expected statutory levies on delivery equity: STT 0.1%, stamp 0.015% on
    // buys, exchange + SEBI ~0.0031% with GST on brokerage + those.
    const weight = gross * (0.001 + (t.side === "BUY" ? 0.00015 : 0) + 0.0000307 * 1.18) + Math.abs(value - gross) * 0.18;
    return { symbol: t.symbol, scripName: t.scripName, isin: t.isin, side: t.side, quantity: t.quantity, total: t.side === "BUY" ? -value : value, weight };
  });
  const net = cn.obligations.reduce((s, o) => s + obligationNet(o), 0);
  const levies = rows.reduce((s, r) => s + r.total, 0) - net;
  const wsum = rows.reduce((s, r) => s + r.weight, 0) || 1;
  return rows.map(({ weight, ...r }) => ({ ...r, total: r.total - (levies * weight) / wsum }));
}

// ---------- planning ----------

export interface SourceData {
  summaries: ParsedTradeSummary[];
  contractNotes: ParsedContractNote[];
  ledgers: ParsedLedger[];
}

export async function loadSources(acct: AccountConfig): Promise<SourceData> {
  const out: SourceData = { summaries: [], contractNotes: [], ledgers: [] };
  for (const file of await listSourceFiles(acct.sourceDirs)) {
    for (const doc of await readSourceFile(file)) {
      const rep = doc.report;
      if (!rep || !("clientCode" in rep) || rep.clientCode.toUpperCase() !== acct.clientCode.toUpperCase()) continue;
      if (rep.kind === "TRADE_SUMMARY") out.summaries.push(rep);
      else if (rep.kind === "CONTRACT_NOTE") out.contractNotes.push(rep);
      else if (rep.kind === "LEDGER") out.ledgers.push(rep);
    }
  }
  return out;
}

export function resolveItem(acct: AccountConfig, s: ScripTotal, existing: string[]): { item: string; isNew: boolean } {
  for (const k of [s.symbol, s.isin ?? "", s.scripName]) if (k && acct.stockItems[k]) return { item: acct.stockItems[k], isNew: false };
  const byNorm = new Map(existing.map((e) => [norm(e), e]));
  for (const k of [s.symbol, s.scripName]) {
    const hit = k ? byNorm.get(norm(k)) : undefined;
    if (hit) return { item: hit, isNew: false };
  }
  return { item: s.symbol.toUpperCase(), isNew: !existing.includes(s.symbol.toUpperCase()) };
}

export function planVouchers(acct: AccountConfig, src: SourceData, syncFrom: string, existingItems: string[]): { vouchers: PlannedVoucher[]; newItems: string[] } {
  const vouchers: PlannedVoucher[] = [];
  const newItems = new Set<string>();

  // Trades: latest trade report wins for the dates it covers; contract notes fill the rest.
  const byDate = new Map<string, { rows: ScripTotal[]; source: string }>();
  const summaries = [...src.summaries].sort((a, b) => a.periodTo.localeCompare(b.periodTo));
  for (const s of summaries) {
    const dates = new Set(s.trades.map((t) => t.tradeDate));
    for (const d of dates) byDate.set(d, { rows: fromTradeSummary(s.trades.filter((t) => t.tradeDate === d && t.segment !== "FNO")), source: `trade report to ${s.periodTo}` });
  }
  const covered = (d: string) => summaries.some((s) => d >= s.periodFrom && d <= s.periodTo);
  const cnByDate = new Map<string, ParsedContractNote[]>();
  for (const cn of src.contractNotes) cnByDate.set(cn.tradeDate, [...(cnByDate.get(cn.tradeDate) ?? []), cn]);
  for (const [d, cns] of cnByDate) {
    if (byDate.has(d) || covered(d)) continue;
    byDate.set(d, { rows: cns.flatMap(fromContractNote), source: `contract note ${cns.map((c) => c.contractNoteNo).join(",")}` });
  }

  for (const [date, { rows, source }] of [...byDate].sort()) {
    if (date < syncFrom || rows.length === 0) continue;
    // One line per Tally stock item and side (NSE and BSE fills of a scrip merge).
    const resolved = rows.map((s) => {
      const { item, isNew } = resolveItem(acct, s, existingItems);
      if (isNew) newItems.add(item);
      return { ...s, symbol: item };
    });
    const stock: StockLine[] = mergeScrips(resolved).map((s) => ({ item: s.symbol, symbol: s.symbol, side: s.side, quantity: s.quantity, amount: r0(Math.abs(s.total)) }));
    const brokerAmount = stock.reduce((sum, l) => sum + (l.side === "SELL" ? l.amount : -l.amount), 0);
    const angelAmount = r2(rows.reduce((sum, r) => sum + r.total, 0));
    vouchers.push({ key: `${acct.clientCode}:${date}:TRADES`, kind: "TRADES", date, voucherType: "Journal", brokerAmount, stock, narration: "", source, angelAmount });
  }

  // Charges and funds from the latest ledger covering each date.
  const ledgers = [...src.ledgers].sort((a, b) => a.periodTo.localeCompare(b.periodTo));
  const latestFor = (d: string) => [...ledgers].reverse().find((l) => d >= l.periodFrom && d <= l.periodTo);
  const seen = new Map<string, number>();
  for (const l of ledgers) {
    for (const e of l.entries) {
      if (e.book !== "Combined" || e.isOpening || e.date < syncFrom || latestFor(e.date) !== l) continue;
      const desc = e.description.toUpperCase();
      let kind: VoucherKind | null = null;
      if (/DP CHARGES|MAINTENANCE|AMC|DEMAT/.test(desc)) kind = "CHARGES";
      else if (/FUNDS ADDED|FUNDS RECEIVED|PAYIN|PAY IN/.test(desc)) kind = "FUNDS_IN";
      else if (/WITHDRAW|PAYOUT|PAY OUT|FUNDS PAID/.test(desc)) kind = "FUNDS_OUT";
      if (!kind) continue; // trades come from the trade report / contract notes; buyback pairs net to zero
      const angelAmount = r2(e.credit - e.debit);
      const n = (seen.get(`${e.date}:${kind}`) ?? 0) + 1;
      seen.set(`${e.date}:${kind}`, n);
      vouchers.push({
        key: `${acct.clientCode}:${e.date}:${kind}:${n}`,
        kind,
        date: e.date,
        voucherType: kind === "CHARGES" ? "Journal" : kind === "FUNDS_IN" ? "Payment" : "Receipt",
        brokerAmount: r0(angelAmount),
        stock: [],
        narration: kind === "FUNDS_IN" ? "ANGEL ONE LTD" : "",
        source: `ledger to ${l.periodTo}: ${e.description}`,
        angelAmount,
      });
    }
  }
  vouchers.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  return { vouchers, newItems: [...newItems] };
}

// ---------- duplicate check ----------

export function findExisting(v: PlannedVoucher, acct: AccountConfig, tally: TallyVoucher[]): TallyVoucher | undefined {
  const tag = `[FWOS ${v.key}]`;
  const tagged = tally.find((t) => t.narration.includes(tag));
  if (tagged) return tagged;
  const brokerEffect = (t: TallyVoucher) => -t.lines.filter((l) => l.ledger === acct.brokerLedger).reduce((s, l) => s + l.amount, 0);
  const sameDay = tally.filter((t) => t.date === v.date);
  if (v.kind === "TRADES") return sameDay.find((t) => t.lines.some((l) => l.ledger === acct.investmentLedger));
  if (v.kind === "CHARGES") return sameDay.find((t) => t.lines.some((l) => l.ledger === acct.chargesLedger) && Math.abs(brokerEffect(t) - v.brokerAmount) <= 1);
  return sameDay.find((t) => t.type === v.voucherType && Math.abs(brokerEffect(t) - v.brokerAmount) <= 1);
}

// ---------- Tally XML ----------

const amt = (n: number) => n.toFixed(2);

export function voucherXml(v: PlannedVoucher, acct: AccountConfig): string {
  const narration = `${v.narration ? `${v.narration} ` : ""}[FWOS ${v.key}]`;
  const entry = (ledger: string, amount: number, inner = "") =>
    `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEscape(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amt(amount)}</AMOUNT>${inner}</ALLLEDGERENTRIES.LIST>`;
  const lines: string[] = [];
  if (v.kind === "TRADES") {
    for (const side of ["BUY", "SELL"] as const) {
      const ls = v.stock.filter((l) => l.side === side);
      if (!ls.length) continue;
      const sign = side === "BUY" ? -1 : 1; // Tally: negative = debit
      const inv = ls
        .map((l) => {
          const rate = (l.amount / l.quantity).toFixed(2);
          return `<INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>${xmlEscape(l.item)}</STOCKITEMNAME><ISDEEMEDPOSITIVE>${sign < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><RATE>${rate}/${acct.unit}</RATE><AMOUNT>${amt(sign * l.amount)}</AMOUNT><ACTUALQTY> ${l.quantity} ${acct.unit}</ACTUALQTY><BILLEDQTY> ${l.quantity} ${acct.unit}</BILLEDQTY></INVENTORYALLOCATIONS.LIST>`;
        })
        .join("");
      lines.push(entry(acct.investmentLedger, sign * ls.reduce((s, l) => s + l.amount, 0), inv));
    }
    lines.push(entry(acct.brokerLedger, -v.brokerAmount));
  } else if (v.kind === "CHARGES") {
    lines.push(entry(acct.chargesLedger, v.brokerAmount), entry(acct.brokerLedger, -v.brokerAmount));
  } else {
    lines.push(entry(acct.brokerLedger, -v.brokerAmount), entry(acct.bankLedger, v.brokerAmount));
  }
  return `<VOUCHER VCHTYPE="${v.voucherType}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${tallyDate(v.date)}</DATE><EFFECTIVEDATE>${tallyDate(v.date)}</EFFECTIVEDATE><VOUCHERTYPENAME>${v.voucherType}</VOUCHERTYPENAME><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW><NARRATION>${xmlEscape(narration)}</NARRATION>${lines.join("")}</VOUCHER>`;
}

export const stockItemXml = (name: string, acct: AccountConfig) =>
  `<STOCKITEM NAME="${xmlEscape(name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(name)}</NAME></NAME.LIST><PARENT>${acct.stockGroup === "Primary" ? "" : xmlEscape(acct.stockGroup)}</PARENT><BASEUNITS>${xmlEscape(acct.unit)}</BASEUNITS></STOCKITEM>`;

// ---------- run ----------

const pad = (n: number) => String(n).padStart(2, "0");
function istStamp(): { day: string; time: string } {
  const d = new Date(Date.now() + 330 * 60_000);
  return { day: `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`, time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}` };
}

function logger() {
  const dir = path.join(ROOT, "logs");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const { day } = istStamp();
  const file = path.join(dir, `fwos-tally-sync-${day}.log`);
  return (event: Record<string, unknown>) => {
    const line = JSON.stringify({ at: `${istStamp().day} ${istStamp().time} IST`, ...event });
    appendFileSync(file, `${line}\n`);
    console.log(line);
  };
}

export async function runSync(cfg: SyncConfig): Promise<void> {
  const log = logger();
  for (const acct of cfg.accounts) {
    const tally = new TallyClient(cfg.tallyUrl, acct.company);
    let open: string[];
    try {
      open = await tally.openCompanies();
    } catch (error) {
      log({ event: "tally-unreachable", client: acct.clientCode, error: String(error) });
      continue;
    }
    if (!open.includes(acct.company)) {
      log({ event: "company-not-open", client: acct.clientCode, company: acct.company });
      continue;
    }
    const src = await loadSources(acct);
    const items = await tally.stockItems();
    const { vouchers, newItems } = planVouchers(acct, src, cfg.syncFrom, items);
    const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const existing = await tally.vouchers(cfg.syncFrom, today, acct.brokerLedger);

    const toPost: PlannedVoucher[] = [];
    let matched = 0;
    for (const v of vouchers) {
      const hit = findExisting(v, acct, existing);
      const brokerInTally = hit ? -hit.lines.filter((l) => l.ledger === acct.brokerLedger).reduce((s, l) => s + l.amount, 0) : undefined;
      if (hit) {
        matched++;
        if (Math.abs((brokerInTally ?? 0) - v.brokerAmount) > 1)
          log({ event: "exists-differs", client: acct.clientCode, key: v.key, tally: `${hit.type} ${hit.number}`, planned: v.brokerAmount, inTally: brokerInTally, diff: r2((brokerInTally ?? 0) - v.brokerAmount) });
        continue;
      }
      toPost.push(v);
      log({ event: cfg.mode === "post" ? "posting" : "would-post", client: acct.clientCode, key: v.key, type: v.voucherType, brokerAmount: v.brokerAmount, angelAmount: v.angelAmount, source: v.source, lines: v.stock.map((l) => `${l.side} ${l.item} ${l.quantity} @ ${(l.amount / l.quantity).toFixed(2)} = ${l.amount}`) });
    }
    const needItems = newItems.filter((n) => toPost.some((v) => v.stock.some((l) => l.item === n)));
    log({ event: "checked", client: acct.clientCode, mode: cfg.mode, planned: vouchers.length, alreadyInTally: matched, toPost: toPost.length });
    if (needItems.length) log({ event: cfg.mode === "post" ? "creating-stock-items" : "would-create-stock-items", client: acct.clientCode, items: needItems });
    if (cfg.mode !== "post" || toPost.length === 0) continue;

    if (needItems.length) {
      const res = await tally.importData("All Masters", needItems.map((n) => stockItemXml(n, acct)).join(""));
      log({ event: "stock-items-result", client: acct.clientCode, created: res.created, errors: res.errors });
      if (res.errors) {
        log({ event: "stopped", client: acct.clientCode, reason: "stock item creation failed", raw: res.raw.slice(0, 2000) });
        continue;
      }
    }
    for (const v of toPost) {
      const res = await tally.importData("Vouchers", voucherXml(v, acct));
      log({ event: res.created === 1 && !res.errors ? "posted" : "post-failed", client: acct.clientCode, key: v.key, created: res.created, errors: res.errors, vchId: res.lastVchId, raw: res.errors ? res.raw.slice(0, 2000) : undefined });
      if (res.errors) break;
    }
  }
}

export const tallySyncConfigPath = (): string => path.join(ROOT, "config", "fwos-tally-sync.json");

export function loadConfig(file: string): SyncConfig {
  return JSON.parse(readFileSync(file, "utf8")) as SyncConfig;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const file = flag("--config") ?? tallySyncConfigPath();
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify({ mode: "preview", tallyUrl: "http://localhost:9000", syncFrom: "", accounts: [] }, null, 2));
    console.log(`Created ${file}; fill in the accounts.`);
    return;
  }
  const cfg = loadConfig(file);
  const mode = flag("--mode");
  if (mode === "preview" || mode === "post") cfg.mode = mode;
  await runSync(cfg);
}

if (process.argv[1] && /angelTallySync\.(ts|js|mjs)$/.test(process.argv[1])) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
