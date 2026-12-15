// Angel One -> Tally vouchers, in the books' own pattern (learned from the
// Dixita Kunal Desai company, FY 2026-27). Pure: no database, files or network.
//
// * One Journal per trade date. The investment ledger ("Share Investments")
//   carries one stock line per scrip: quantity, rate = amount / quantity,
//   amount = Angel's per-scrip grand total (brokerage, STT and levies
//   included) rounded to the rupee. Buys debit it, sells credit it; the broker
//   ledger ("Angel Broking Pvt Ltd") takes the net.
// * DP charges and account maintenance: Journal, Dr charges ledger, Cr broker.
// * Funds added to Angel: Payment, Dr broker, Cr bank. Withdrawn: Receipt.
// * Bonus: Stock Journal bringing in the new shares at nil cost. Split: Stock
//   Journal taking out the old quantity and bringing in the new at the same cost.
//
// Per-scrip totals, best source first: Angel's date-wise trade report (exact),
// the contract note (its day levies spread over its scrips, so the day ties
// to Angel), or the live trade book with charges estimated at Angel's rates
// (marked estimated; checked again when the contract note arrives).
import { tallyDate, xmlEscape, type TallyVoucher } from "./tallyClient";

export type VoucherKind = "TRADES" | "CHARGES" | "FUNDS_IN" | "FUNDS_OUT" | "BONUS" | "SPLIT";
export type TradeSource = "TRADE_SUMMARY" | "CONTRACT_NOTE" | "SMARTAPI";

export interface CompanyLink {
  clientCode: string;
  brokerLedger: string;
  investmentLedger: string;
  chargesLedger: string;
  bankLedger: string | null;
  unit: string;
  /** Angel symbol, BSE code or ISIN -> Tally stock item name. */
  itemMap: Record<string, string>;
}

/** One trade as stored from Angel (any source). */
export interface AngelTrade {
  tradeDate: string;
  source: TradeSource;
  exchange: string;
  segment: string;
  product: string;
  symbol: string;
  scripName: string;
  isin: string | null;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  netRate: number | null;
  brokerage: number;
  otherCharges: number;
}

/** Contract note obligation of one exchange segment. */
export interface AngelObligation {
  tradeDate: string;
  payInPayOut: number;
  /** STT + GST + exchange + SEBI + stamp. */
  levies: number;
}

export interface AngelLedgerRow {
  date: string;
  description: string;
  debit: number;
  credit: number;
  /** Positive = money with Angel. */
  balance: number;
}

export interface CorporateAction {
  id: string;
  symbol: string;
  isin: string | null;
  kind: "BONUS" | "SPLIT";
  ratioFrom: number;
  ratioTo: number;
  exDate: string;
}

export interface StockLine {
  item: string;
  side: "BUY" | "SELL" | "IN" | "OUT";
  quantity: number;
  /** Rupees, positive. */
  amount: number;
}

export interface PlannedVoucher {
  key: string;
  kind: VoucherKind;
  date: string;
  voucherType: "Journal" | "Payment" | "Receipt" | "Stock Journal";
  /** Broker ledger effect: positive = Dr broker (Angel owes the client more). */
  amount: number;
  angelAmount: number;
  lines: StockLine[];
  narration: string;
  source: string;
  estimated: boolean;
}

export interface ScripTotal {
  symbol: string;
  scripName: string;
  isin: string | null;
  side: "BUY" | "SELL";
  quantity: number;
  /** Signed: + receivable (sell), - payable (buy). */
  total: number;
}

const r0 = (n: number) => Math.round(n);
export const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.toUpperCase().replace(/-EQ$|-BE$/, "").replace(/LIMITED|LTD|\(DELIVERY\)|[^A-Z0-9]/g, "");
const isEquityDelivery = (t: AngelTrade) => t.product === "DELIVERY" && /CAPITAL|EQUITY|CASH/i.test(t.segment);

// ---------- per-scrip totals ----------

/** Trade report: grand total = value -/+ brokerage and levies. */
export function fromTradeSummary(trades: AngelTrade[]): ScripTotal[] {
  return trades.map((t) => {
    const value = t.quantity * t.price;
    const costs = t.brokerage + t.otherCharges;
    return { symbol: t.symbol, scripName: t.scripName, isin: t.isin, side: t.side, quantity: t.quantity, total: t.side === "BUY" ? -(value + costs) : value - costs };
  });
}

/** Statutory levies Angel charges on delivery equity, used to weight or estimate. */
function expectedLevies(t: AngelTrade, brokerage: number): number {
  const gross = t.quantity * t.price;
  const exch = gross * (t.exchange === "BSE" ? 0.0000375 : 0.0000297);
  const sebi = gross * 0.000001;
  return gross * 0.001 + (t.side === "BUY" ? gross * 0.00015 : 0) + exch + sebi + 0.18 * (brokerage + exch + sebi);
}

/** Contract note: spread the day's levies over its scrips so the day ties to Angel. */
export function fromContractNote(trades: AngelTrade[], obligations: AngelObligation[]): ScripTotal[] {
  const rows = trades.map((t) => {
    const after = t.netRate && t.netRate > 0 ? t.netRate : t.price;
    const value = t.quantity * after;
    const brokerage = Math.abs(value - t.quantity * t.price);
    return { symbol: t.symbol, scripName: t.scripName, isin: t.isin, side: t.side, quantity: t.quantity, total: t.side === "BUY" ? -value : value, weight: expectedLevies(t, brokerage) };
  });
  const levies = obligations.reduce((s, o) => s + o.levies, 0);
  const wsum = rows.reduce((s, r) => s + r.weight, 0) || 1;
  return rows.map(({ weight, ...r }) => ({ ...r, total: r.total - (levies * weight) / wsum }));
}

/** Live trade book: brokerage 0.1% and statutory levies at Angel's rates (estimate). */
export function fromTradeBook(trades: AngelTrade[]): ScripTotal[] {
  return trades.map((t) => {
    const value = t.quantity * t.price;
    const brokerage = value * 0.001;
    const costs = brokerage + expectedLevies(t, brokerage);
    return { symbol: t.symbol, scripName: t.scripName, isin: t.isin, side: t.side, quantity: t.quantity, total: t.side === "BUY" ? -(value + costs) : value - costs };
  });
}

export interface TradeDay {
  date: string;
  source: TradeSource;
  rows: ScripTotal[];
  /** Angel's day net (+ receivable), unrounded. */
  net: number;
}

/**
 * Trade days with the best source for each. Live fills are used only for
 * delivery equity and only once the day's trading is over (`closedBefore`).
 */
export function tradeDays(trades: AngelTrade[], obligations: AngelObligation[], closedBefore: string): TradeDay[] {
  const dates = [...new Set(trades.map((t) => t.tradeDate))].sort();
  const out: TradeDay[] = [];
  for (const date of dates) {
    const day = trades.filter((t) => t.tradeDate === date && !/FUT|OPT|FNO|FO/i.test(`${t.segment} ${t.product}`));
    const pick = (s: TradeSource) => day.filter((t) => t.source === s);
    let rows: ScripTotal[] = [];
    let source: TradeSource = "TRADE_SUMMARY";
    if (pick("TRADE_SUMMARY").length) rows = fromTradeSummary(pick("TRADE_SUMMARY"));
    else if (pick("CONTRACT_NOTE").length) {
      source = "CONTRACT_NOTE";
      rows = fromContractNote(pick("CONTRACT_NOTE"), obligations.filter((o) => o.tradeDate === date));
    } else {
      source = "SMARTAPI";
      const live = pick("SMARTAPI");
      if (date >= closedBefore || live.some((t) => !isEquityDelivery(t))) continue;
      rows = fromTradeBook(live);
    }
    if (rows.length) out.push({ date, source, rows, net: r2(rows.reduce((s, r) => s + r.total, 0)) });
  }
  return out;
}

// ---------- stock items ----------

export function resolveItem(link: CompanyLink, s: { symbol: string; isin: string | null; scripName: string }, existing: string[], loose = false): { item: string; isNew: boolean } {
  const symbol = s.symbol.replace(/-EQ$|-BE$/, "");
  for (const k of [symbol, s.isin ?? "", s.scripName]) if (k && link.itemMap[k]) return { item: link.itemMap[k], isNew: false };
  const byNorm = new Map(existing.map((e) => [norm(e), e]));
  for (const k of [symbol, s.scripName]) {
    const hit = k ? byNorm.get(norm(k)) : undefined;
    if (hit) return { item: hit, isNew: false };
  }
  if (loose) {
    // Matching only (never posting): a unique Tally item whose name starts with
    // the symbol or the first word of the scrip name, or the other way round.
    for (const k of [symbol, s.scripName.split(/[\s-]/)[0] ?? ""]) {
      const n = norm(k);
      if (n.length < 3) continue;
      const hits = existing.filter((e) => {
        const m = norm(e);
        return m.length >= 3 && (m.startsWith(n) || n.startsWith(m));
      });
      if (hits.length === 1) return { item: hits[0], isNew: false };
    }
  }
  const name = symbol.toUpperCase();
  return { item: name, isNew: !existing.includes(name) };
}

// ---------- planning ----------

export interface PlanInput {
  link: CompanyLink;
  postFrom: string;
  days: TradeDay[];
  ledger: AngelLedgerRow[];
  corporateActions: CorporateAction[];
  /** Tally quantity and value of an item just before a date (for bonus/split). */
  stockBefore: (item: string, date: string) => { quantity: number; value: number } | undefined;
  existingItems: string[];
}

export function planVouchers(input: PlanInput): { vouchers: PlannedVoucher[]; newItems: string[] } {
  const { link, postFrom } = input;
  const vouchers: PlannedVoucher[] = [];
  const newItems = new Set<string>();

  for (const day of input.days) {
    if (day.date < postFrom) continue;
    // One line per Tally stock item and side (NSE and BSE fills of a scrip merge).
    const merged = new Map<string, StockLine>();
    for (const r of day.rows) {
      const { item, isNew } = resolveItem(link, r, input.existingItems);
      if (isNew) newItems.add(item);
      const k = `${item}|${r.side}`;
      const m = merged.get(k) ?? { item, side: r.side, quantity: 0, amount: 0 };
      m.quantity += r.quantity;
      m.amount += Math.abs(r.total);
      merged.set(k, m);
    }
    const lines = [...merged.values()].map((l) => ({ ...l, amount: r0(l.amount) }));
    const amount = lines.reduce((s, l) => s + (l.side === "SELL" ? l.amount : -l.amount), 0);
    vouchers.push({
      key: `${link.clientCode}:${day.date}:TRADES`,
      kind: "TRADES",
      date: day.date,
      voucherType: "Journal",
      amount,
      angelAmount: day.net,
      lines,
      narration: "",
      source: day.source === "TRADE_SUMMARY" ? "Angel trade report" : day.source === "CONTRACT_NOTE" ? "Angel contract note" : "Angel trade book (charges estimated)",
      estimated: day.source === "SMARTAPI",
    });
  }

  const seen = new Map<string, number>();
  for (const e of input.ledger) {
    if (e.date < postFrom) continue;
    const kind = ledgerKind(e.description);
    if (!kind) continue;
    const angelAmount = r2(e.credit - e.debit);
    const n = (seen.get(`${e.date}:${kind}`) ?? 0) + 1;
    seen.set(`${e.date}:${kind}`, n);
    if (kind !== "CHARGES" && !link.bankLedger) continue;
    vouchers.push({
      key: `${link.clientCode}:${e.date}:${kind}:${n}`,
      kind,
      date: e.date,
      voucherType: kind === "CHARGES" ? "Journal" : kind === "FUNDS_IN" ? "Payment" : "Receipt",
      amount: r0(angelAmount),
      angelAmount,
      lines: [],
      narration: kind === "FUNDS_IN" ? "ANGEL ONE LTD" : "",
      source: `Angel ledger: ${e.description}`,
      estimated: false,
    });
  }

  for (const ca of input.corporateActions) {
    if (ca.exDate < postFrom || ca.ratioFrom <= 0 || ca.ratioTo <= 0) continue;
    const { item } = resolveItem(link, { symbol: ca.symbol, isin: ca.isin, scripName: ca.symbol }, input.existingItems);
    const held = input.stockBefore(item, ca.exDate);
    if (!held || held.quantity <= 0) continue;
    const lines: StockLine[] =
      ca.kind === "BONUS"
        ? [{ item, side: "IN", quantity: Math.floor((held.quantity * ca.ratioTo) / ca.ratioFrom), amount: 0 }]
        : [
            { item, side: "OUT", quantity: held.quantity, amount: r2(held.value) },
            { item, side: "IN", quantity: Math.floor((held.quantity * ca.ratioTo) / ca.ratioFrom), amount: r2(held.value) },
          ];
    vouchers.push({
      key: `${link.clientCode}:${ca.exDate}:${ca.kind}:${ca.id}`,
      kind: ca.kind,
      date: ca.exDate,
      voucherType: "Stock Journal",
      amount: 0,
      angelAmount: 0,
      lines,
      narration: `${ca.kind === "BONUS" ? "Bonus" : "Split"} ${ca.ratioFrom}:${ca.ratioTo} ${ca.symbol}`,
      source: "Approved corporate action",
      estimated: false,
    });
  }

  vouchers.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  return { vouchers, newItems: [...newItems] };
}

export function ledgerKind(description: string): VoucherKind | null {
  const d = description.toUpperCase();
  if (/BUYBACK|BUY BACK|TRADES EXECUTED|OPENING/.test(d)) return null;
  if (/DP CHARGES|MAINTENANCE|AMC|DEMAT|PLEDGE|STAMP DUTY CHARGES REVERSED|CHARGES REVERSED/.test(d)) return "CHARGES";
  if (/FUNDS ADDED|FUNDS RECEIVED|PAYIN|PAY IN/.test(d)) return "FUNDS_IN";
  if (/WITHDRAW|PAYOUT|PAY OUT|FUNDS PAID|QUARTERLY SETTLEMENT|MONTHLY SETTLEMENT|RUNNING ACCOUNT SETTLEMENT/.test(d)) return "FUNDS_OUT";
  return null;
}

// ---------- duplicate check ----------

export const tagOf = (key: string) => `[FWOS ${key}]`;

export const brokerEffect = (t: TallyVoucher, brokerLedger: string) =>
  -t.lines.filter((l) => l.ledger === brokerLedger).reduce((s, l) => s + l.amount, 0);

export function findExisting(v: PlannedVoucher, link: CompanyLink, tally: TallyVoucher[]): TallyVoucher | undefined {
  const tagged = tally.find((t) => t.narration.includes(tagOf(v.key)));
  if (tagged) return tagged;
  const sameDay = tally.filter((t) => t.date === v.date);
  if (v.kind === "TRADES") return sameDay.find((t) => t.lines.some((l) => l.ledger === link.investmentLedger));
  if (v.kind === "CHARGES") return sameDay.find((t) => t.lines.some((l) => l.ledger === link.chargesLedger) && Math.abs(brokerEffect(t, link.brokerLedger) - v.amount) <= 1);
  if (v.kind === "BONUS" || v.kind === "SPLIT") return sameDay.find((t) => t.type === "Stock Journal" && t.narration.toUpperCase().includes(v.kind));
  return sameDay.find((t) => t.type === v.voucherType && Math.abs(brokerEffect(t, link.brokerLedger) - v.amount) <= 1);
}

// ---------- Tally XML ----------

const amt = (n: number) => n.toFixed(2);

export function voucherXml(v: PlannedVoucher, link: CompanyLink): string {
  const narration = `${v.narration ? `${v.narration} ` : ""}${tagOf(v.key)}`;
  const head = (view: string) =>
    `<VOUCHER VCHTYPE="${v.voucherType}" ACTION="Create" OBJVIEW="${view}"><DATE>${tallyDate(v.date)}</DATE><EFFECTIVEDATE>${tallyDate(v.date)}</EFFECTIVEDATE><VOUCHERTYPENAME>${v.voucherType}</VOUCHERTYPENAME><PERSISTEDVIEW>${view}</PERSISTEDVIEW><NARRATION>${xmlEscape(narration)}</NARRATION>`;
  const qty = (q: number) => ` ${q} ${link.unit}`;

  if (v.voucherType === "Stock Journal") {
    const inv = (l: StockLine) => {
      const isIn = l.side === "IN";
      const rate = l.quantity ? (l.amount / l.quantity).toFixed(2) : "0.00";
      return `<${isIn ? "INVENTORYENTRIESIN" : "INVENTORYENTRIESOUT"}.LIST><STOCKITEMNAME>${xmlEscape(l.item)}</STOCKITEMNAME><ISDEEMEDPOSITIVE>${isIn ? "Yes" : "No"}</ISDEEMEDPOSITIVE><RATE>${rate}/${link.unit}</RATE><AMOUNT>${amt(isIn ? -l.amount : l.amount)}</AMOUNT><ACTUALQTY>${qty(l.quantity)}</ACTUALQTY><BILLEDQTY>${qty(l.quantity)}</BILLEDQTY></${isIn ? "INVENTORYENTRIESIN" : "INVENTORYENTRIESOUT"}.LIST>`;
    };
    return `${head("Consumption Voucher View")}${v.lines.filter((l) => l.side === "OUT").map(inv).join("")}${v.lines.filter((l) => l.side === "IN").map(inv).join("")}</VOUCHER>`;
  }

  const entry = (ledger: string, amount: number, inner = "") =>
    `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xmlEscape(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amt(amount)}</AMOUNT>${inner}</ALLLEDGERENTRIES.LIST>`;
  const lines: string[] = [];
  if (v.kind === "TRADES") {
    for (const side of ["BUY", "SELL"] as const) {
      const ls = v.lines.filter((l) => l.side === side);
      if (!ls.length) continue;
      const sign = side === "BUY" ? -1 : 1; // Tally: negative = debit
      const inv = ls
        .map(
          (l) =>
            `<INVENTORYALLOCATIONS.LIST><STOCKITEMNAME>${xmlEscape(l.item)}</STOCKITEMNAME><ISDEEMEDPOSITIVE>${sign < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><RATE>${(l.amount / l.quantity).toFixed(2)}/${link.unit}</RATE><AMOUNT>${amt(sign * l.amount)}</AMOUNT><ACTUALQTY>${qty(l.quantity)}</ACTUALQTY><BILLEDQTY>${qty(l.quantity)}</BILLEDQTY></INVENTORYALLOCATIONS.LIST>`,
        )
        .join("");
      lines.push(entry(link.investmentLedger, sign * ls.reduce((s, l) => s + l.amount, 0), inv));
    }
    lines.push(entry(link.brokerLedger, -v.amount));
  } else if (v.kind === "CHARGES") {
    lines.push(entry(link.chargesLedger, v.amount), entry(link.brokerLedger, -v.amount));
  } else {
    lines.push(entry(link.brokerLedger, -v.amount), entry(link.bankLedger ?? "", v.amount));
  }
  return `${head("Accounting Voucher View")}${lines.join("")}</VOUCHER>`;
}

export const stockItemXml = (name: string, unit: string) =>
  `<STOCKITEM NAME="${xmlEscape(name)}" ACTION="Create"><NAME.LIST><NAME>${xmlEscape(name)}</NAME></NAME.LIST><PARENT></PARENT><BASEUNITS>${xmlEscape(unit)}</BASEUNITS></STOCKITEM>`;
