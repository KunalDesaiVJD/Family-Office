// Tax harvesting planner for listed equity (delivery) held in Angel demats.
//
// Each PAN is a separate taxpayer. For the current tax year it works out the
// capital-gains tax already locked in by sales so far, then suggests sales
// today (to be bought back on the next trading day) that either
//   1. book losses against gains ("Book loss"), or
//   2. use the unused Rs 1.25 lakh LTCG exemption so the buy-back resets the
//      cost higher ("Use exemption").
// Sales always follow FIFO within a demat account (the law and the depository
// take the oldest shares first), so a suggestion is "sell Q shares of X in
// account A", and its gain is the sum of the oldest Q shares' gains.
//
// Rules (Income-tax Act, 2025, effective 1 April 2026; same substance as the
// 1961 Act s.111A/112A/70/74; checked 15 Dec 2026):
//   STCG on STT-paid listed equity (held 12 months or less): 20%  (s.196)
//   LTCG on STT-paid listed equity (held over 12 months):   12.5% above
//     Rs 1,25,000 a year, no indexation                       (s.198)
//   Short-term loss sets off against short- or long-term gains; long-term
//   loss only against long-term gains; the exemption applies after set-off;
//   unabsorbed loss carries forward 8 years.
//   Surcharge on these gains is capped at 15%; 4% cess on top.
// Pure functions: no I/O. Outputs are estimates, not tax advice.

import { isLongTerm, longTermFrom } from "@/lib/portfolio/holdingPeriod";

export interface HarvestRules {
  stRate: number;
  ltRate: number;
  ltExemption: number;
  cess: number;
  /** Surcharge rate on capital-gains tax for this taxpayer (0, 0.10 or 0.15). */
  surcharge: number;
}

export const HARVEST_RULES_FY2026_27: HarvestRules = {
  stRate: 0.2,
  ltRate: 0.125,
  ltExemption: 125_000,
  cess: 0.04,
  surcharge: 0,
};

/** Angel One equity delivery charges (checked 15 Dec 2026), for estimates. */
export interface ChargeRates {
  brokeragePct: number;
  brokerageMax: number;
  brokerageMin: number;
  sttPct: number;
  exchangePct: number;
  sebiPct: number;
  stampBuyPct: number;
  gstPct: number;
  /** DP charge per scrip per sell day (before GST). */
  dpPerSell: number;
}

// Checked against 1,715 delivery orders in the family's 2026-27 contract
// notes (Reports\fwos-angel-charges-reference-20261215.md): Angel charged
// 0.1% of the order value with no Rs 20 cap and no minimum (one account,
// R79424, pays 0.2%); exchange charges were 0.00307% on NSE.
export const ANGEL_DELIVERY_CHARGES: ChargeRates = {
  brokeragePct: 0.001,
  brokerageMax: Number.MAX_SAFE_INTEGER,
  brokerageMin: 0,
  sttPct: 0.001,
  exchangePct: 0.0000307,
  sebiPct: 0.000001,
  stampBuyPct: 0.00015,
  gstPct: 0.18,
  dpPerSell: 20,
};

export interface ChargeBreakup {
  sell: number;
  buy: number;
  stt: number;
  total: number;
}

/** Charges for selling today and buying the same quantity back tomorrow at about the same price. */
export function roundTripCharges(value: number, r: ChargeRates = ANGEL_DELIVERY_CHARGES): ChargeBreakup {
  if (!(value > 0)) return { sell: 0, buy: 0, stt: 0, total: 0 };
  const brokerage = Math.max(r.brokerageMin, Math.min(r.brokerageMax, value * r.brokeragePct));
  const exch = value * r.exchangePct;
  const sebi = value * r.sebiPct;
  const stt = value * r.sttPct;
  const sell = brokerage + exch + sebi + stt + r.dpPerSell + (brokerage + exch + sebi + r.dpPerSell) * r.gstPct;
  const buy = brokerage + exch + sebi + stt + value * r.stampBuyPct + (brokerage + exch + sebi) * r.gstPct;
  return { sell: round2(sell), buy: round2(buy), stt: round2(stt * 2), total: round2(sell + buy) };
}

export interface TaxPosition {
  /** Net short-term result for the year (gains minus losses). */
  st: number;
  /** Net long-term result for the year (gains minus losses). */
  lt: number;
}

export interface TaxOutcome {
  tax: number;
  taxableSt: number;
  taxableLt: number;
  exemptionUsed: number;
  exemptionLeft: number;
  carryForward: number;
}

/** Capital-gains tax on listed equity for one taxpayer and year, after set-off and the LTCG exemption. */
export function capitalGainsTax(p: TaxPosition, rules: HarvestRules = HARVEST_RULES_FY2026_27): TaxOutcome {
  let st = p.st;
  let lt = p.lt;
  // A short-term loss is set off against long-term gains; a long-term loss cannot touch short-term gains.
  if (st < 0 && lt > 0) {
    const use = Math.min(-st, lt);
    st += use;
    lt -= use;
  }
  const taxableSt = Math.max(0, st);
  const ltGain = Math.max(0, lt);
  const exemptionUsed = Math.min(ltGain, rules.ltExemption);
  const taxableLt = ltGain - exemptionUsed;
  const base = taxableSt * rules.stRate + taxableLt * rules.ltRate;
  return {
    tax: round2(base * (1 + rules.surcharge) * (1 + rules.cess)),
    taxableSt: round2(taxableSt),
    taxableLt: round2(taxableLt),
    exemptionUsed: round2(exemptionUsed),
    exemptionLeft: round2(rules.ltExemption - exemptionUsed),
    carryForward: round2(Math.max(0, -st) + Math.max(0, -lt)),
  };
}

// ---------------------------------------------------------------------------

export interface HarvestLot {
  /** Purchase date, or null when only Angel's long/short-term split is known. */
  buyDate: string | null;
  quantity: number;
  /** Cost per share including the lot's share of buy charges (grandfathered where Angel applies it). */
  costPerShare: number;
  /** Fixed term for undated lots (from Angel's statement). Dated lots are classified by date. */
  term?: "ST" | "LT";
  source?: "books" | "angel";
}

/** One stock in one demat account, with its open lots oldest first. */
export interface HarvestPosition {
  key: string;
  taxpayer: string;
  brokerAccountId: string;
  account: string;
  symbol: string;
  isin: string;
  price: number;
  lots: HarvestLot[];
  /** Set when the position must not be sold (books differ from Angel, bought today, no price...). */
  blocked?: string;
  /** Plan it, but orders cannot be sent from the portal (account not connected to Angel). */
  noOrders?: string;
  priceNote?: string;
  /** Something the user should know, e.g. quantities adjusted to match Angel. */
  warning?: string;
}

export interface TaxpayerAdjustments {
  /** Short- and long-term losses brought forward from earlier years (positive numbers). */
  bfStLoss: number;
  bfLtLoss: number;
  /** Net short- and long-term gains outside these accounts (other brokers, mutual funds). */
  otherSt: number;
  otherLt: number;
  /** Surcharge rate for this taxpayer; overrides the screen setting. */
  surcharge?: number;
}

export interface Taxpayer {
  key: string;
  name: string;
  pan: string;
  realised: TaxPosition;
  /** Where the realised figures come from, for display. */
  realisedNote?: string;
  adjust?: TaxpayerAdjustments;
}

/** Realised result plus other gains, less losses brought forward: the starting point for this year's tax. */
export function startingPosition(t: Taxpayer): TaxPosition {
  const a = t.adjust;
  return {
    st: t.realised.st + (a?.otherSt ?? 0) - (a?.bfStLoss ?? 0),
    lt: t.realised.lt + (a?.otherLt ?? 0) - (a?.bfLtLoss ?? 0),
  };
}

export interface LotView {
  positionKey: string;
  taxpayer: string;
  account: string;
  symbol: string;
  buyDate: string | null;
  quantity: number;
  costPerShare: number;
  price: number;
  gain: number;
  term: "ST" | "LT";
  longTermFrom: string | null;
  source: "books" | "angel";
}

export type SuggestionKind = "BOOK_LOSS" | "USE_EXEMPTION";

export interface Suggestion {
  positionKey: string;
  taxpayer: string;
  brokerAccountId: string;
  account: string;
  symbol: string;
  isin: string;
  kind: SuggestionKind;
  quantity: number;
  price: number;
  value: number;
  stGain: number;
  ltGain: number;
  /** Tax this year before minus after this sale. */
  taxSaved: number;
  /** Future LTCG tax avoided by the higher buy-back cost (exemption use only). */
  futureTaxAvoided: number;
  charges: number;
  netBenefit: number;
  /** Rough money at risk if the price moves 1% before the buy-back. */
  gapRisk1pct: number;
  /** Why the portal cannot send this order (plan only). */
  noOrders?: string;
}

export type DeadlineKind = "WAIT_FOR_LONG_TERM" | "BOOK_LOSS_BEFORE_LONG_TERM";

/** Lots whose term changes before the tax year ends: a reason to wait, or to act first. */
export interface DeadlineItem {
  taxpayer: string;
  account: string;
  symbol: string;
  kind: DeadlineKind;
  quantity: number;
  gain: number;
  longTermFrom: string;
  /** Tax difference between selling now and after the date (estimate). */
  taxDifference: number;
}

export interface TaxpayerPlan {
  key: string;
  name: string;
  pan: string;
  realised: TaxPosition;
  realisedNote?: string;
  adjust?: TaxpayerAdjustments;
  start: TaxPosition;
  surcharge: number;
  unrealised: { stGain: number; stLoss: number; ltGain: number; ltLoss: number };
  before: TaxOutcome;
  after: TaxOutcome;
  afterPosition: TaxPosition;
  suggestions: Suggestion[];
  taxSaved: number;
  futureTaxAvoided: number;
  charges: number;
  netBenefit: number;
}

export interface HarvestPlan {
  asOf: string;
  rules: HarvestRules;
  taxpayers: TaxpayerPlan[];
  lots: LotView[];
  blocked: { positionKey: string; taxpayer: string; account: string; symbol: string; reason: string }[];
  deadlines: DeadlineItem[];
  fyEnd: string;
  warnings: { positionKey: string; taxpayer: string; account: string; symbol: string; note: string }[];
  /** Every position as planned, for the what-if simulator. */
  positions: HarvestPosition[];
  totals: { before: number; after: number; taxSaved: number; futureTaxAvoided: number; charges: number; netBenefit: number };
}

export interface HarvestOptions {
  rules?: HarvestRules;
  charges?: ChargeRates;
  /** Skip suggestions whose net benefit is below this many rupees. */
  minBenefit?: number;
  /** Also suggest sales that use the LTCG exemption (gain harvesting). */
  useExemption?: boolean;
}

interface Segment {
  qty: number;
  gainPerShare: number;
  lt: boolean;
}

export function lotIsLongTerm(l: HarvestLot, saleDate: string): boolean {
  return l.buyDate ? isLongTerm(l.buyDate, saleDate) : l.term === "LT";
}

function segments(p: HarvestPosition, asOf: string, price = p.price): Segment[] {
  return p.lots
    .filter((l) => l.quantity > 0)
    .map((l) => ({ qty: l.quantity, gainPerShare: price - l.costPerShare, lt: lotIsLongTerm(l, asOf) }));
}

/** Last day of the Indian tax year containing a date. */
export function taxYearEnd(date: string): string {
  const [y, m] = date.slice(0, 10).split("-").map(Number);
  return `${m >= 4 ? y + 1 : y}-03-31`;
}

export interface SaleSimulation {
  quantity: number;
  stGain: number;
  ltGain: number;
  before: TaxOutcome;
  after: TaxOutcome;
  taxChange: number;
  charges: number;
  proceeds: number;
}

/** What-if: tax effect of selling q shares (FIFO) of a position at a price on a date, from a starting position. */
export function simulateSale(
  start: TaxPosition,
  p: HarvestPosition,
  quantity: number,
  price: number,
  saleDate: string,
  rules: HarvestRules = HARVEST_RULES_FY2026_27,
  chargeRates: ChargeRates = ANGEL_DELIVERY_CHARGES,
): SaleSimulation {
  const held = p.lots.reduce((s, l) => s + l.quantity, 0);
  const q = Math.max(0, Math.min(Math.floor(quantity), held));
  const g = gainOf(segments(p, saleDate, price), q);
  const before = capitalGainsTax(start, rules);
  const after = capitalGainsTax({ st: start.st + g.st, lt: start.lt + g.lt }, rules);
  const value = q * price;
  const brokerage = value > 0 ? Math.max(chargeRates.brokerageMin, Math.min(chargeRates.brokerageMax, value * chargeRates.brokeragePct)) : 0;
  const sellCharges = value > 0 ? brokerage + value * (chargeRates.sttPct + chargeRates.exchangePct + chargeRates.sebiPct) + chargeRates.dpPerSell + (brokerage + value * (chargeRates.exchangePct + chargeRates.sebiPct) + chargeRates.dpPerSell) * chargeRates.gstPct : 0;
  return {
    quantity: q,
    stGain: round2(g.st),
    ltGain: round2(g.lt),
    before,
    after,
    taxChange: round2(after.tax - before.tax),
    charges: round2(sellCharges),
    proceeds: round2(value - sellCharges),
  };
}

/** ST and LT gain from selling the first q shares (FIFO). */
function gainOf(segs: Segment[], q: number): { st: number; lt: number } {
  let left = q;
  let st = 0;
  let lt = 0;
  for (const s of segs) {
    if (left <= 0) break;
    const take = Math.min(left, s.qty);
    if (s.lt) lt += take * s.gainPerShare;
    else st += take * s.gainPerShare;
    left -= take;
  }
  return { st, lt };
}

/** Quantities worth testing: every lot boundary plus the points where the tax curve bends. */
function candidateQuantities(segs: Segment[], pos: TaxPosition, rules: HarvestRules): number[] {
  const out = new Set<number>();
  let q0 = 0;
  let st = pos.st;
  let lt = pos.lt;
  const E = rules.ltExemption;
  for (const s of segs) {
    const add = (target: number, from: number) => {
      if (s.gainPerShare === 0) return;
      const x = (target - from) / s.gainPerShare;
      if (x > 0 && x < s.qty) {
        out.add(q0 + Math.floor(x));
        out.add(q0 + Math.ceil(x));
      }
    };
    if (s.lt) {
      for (const t of [0, E, -st, E - st]) add(t, lt);
    } else {
      for (const t of [0, -lt, E - lt]) add(t, st);
    }
    q0 += s.qty;
    out.add(q0);
    if (s.lt) lt += s.qty * s.gainPerShare;
    else st += s.qty * s.gainPerShare;
  }
  return [...out].filter((q) => q > 0).sort((a, b) => a - b);
}

function evaluate(
  segs: Segment[],
  q: number,
  price: number,
  pos: TaxPosition,
  taxNow: number,
  rules: HarvestRules,
  charges: ChargeRates,
  mode: SuggestionKind,
) {
  const g = gainOf(segs, q);
  const next = { st: pos.st + g.st, lt: pos.lt + g.lt };
  const after = capitalGainsTax(next, rules);
  const taxSaved = taxNow - after.tax;
  const cost = roundTripCharges(q * price, charges).total;
  let futureTaxAvoided = 0;
  if (mode === "USE_EXEMPTION") {
    // Long-term gain realised inside the exemption is never taxed; the buy-back starts from the higher price.
    const before = capitalGainsTax(pos, rules);
    const absorbed = Math.max(0, Math.min(g.lt, after.exemptionUsed - before.exemptionUsed));
    futureTaxAvoided = absorbed * rules.ltRate * (1 + rules.surcharge) * (1 + rules.cess);
  }
  return { g, next, taxSaved, cost, futureTaxAvoided, net: taxSaved + futureTaxAvoided - cost };
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Build the family plan: one taxpayer at a time, greedy best sale first. */
export function planHarvest(
  taxpayers: Taxpayer[],
  positions: HarvestPosition[],
  asOf: string,
  opts: HarvestOptions = {},
): HarvestPlan {
  const rules = opts.rules ?? HARVEST_RULES_FY2026_27;
  const charges = opts.charges ?? ANGEL_DELIVERY_CHARGES;
  const minBenefit = opts.minBenefit ?? 500;
  const useExemption = opts.useExemption ?? true;
  const day = asOf.slice(0, 10);

  const lots: LotView[] = [];
  const blocked: HarvestPlan["blocked"] = [];
  const warnings: HarvestPlan["warnings"] = [];
  for (const p of positions) {
    for (const l of p.lots) {
      if (l.quantity <= 0) continue;
      const lt = lotIsLongTerm(l, day);
      lots.push({
        positionKey: p.key,
        taxpayer: p.taxpayer,
        account: p.account,
        symbol: p.symbol,
        buyDate: l.buyDate,
        quantity: l.quantity,
        costPerShare: l.costPerShare,
        price: p.price,
        gain: round2(l.quantity * (p.price - l.costPerShare)),
        term: lt ? "LT" : "ST",
        longTermFrom: lt || !l.buyDate ? null : longTermFrom(l.buyDate),
        source: l.source ?? "books",
      });
    }
    if (p.blocked) blocked.push({ positionKey: p.key, taxpayer: p.taxpayer, account: p.account, symbol: p.symbol, reason: p.blocked });
    if (p.warning || p.priceNote) warnings.push({ positionKey: p.key, taxpayer: p.taxpayer, account: p.account, symbol: p.symbol, note: [p.warning, p.priceNote].filter(Boolean).join(" ") });
  }

  const plans: TaxpayerPlan[] = taxpayers.map((tp) => {
    const mine = positions.filter((p) => p.taxpayer === tp.key);
    const unrealised = { stGain: 0, stLoss: 0, ltGain: 0, ltLoss: 0 };
    for (const l of lots.filter((x) => x.taxpayer === tp.key)) {
      if (l.term === "ST") l.gain >= 0 ? (unrealised.stGain += l.gain) : (unrealised.stLoss += l.gain);
      else l.gain >= 0 ? (unrealised.ltGain += l.gain) : (unrealised.ltLoss += l.gain);
    }
    const tpRules: HarvestRules = { ...rules, surcharge: tp.adjust?.surcharge ?? rules.surcharge };
    const start = startingPosition(tp);
    const before = capitalGainsTax(start, tpRules);
    let pos: TaxPosition = { ...start };
    const suggestions: Suggestion[] = [];
    const used = new Set<string>();
    const sellable = mine.filter((p) => !p.blocked && p.price > 0);

    const run = (mode: SuggestionKind) => {
      for (let guard = 0; guard < sellable.length; guard++) {
        const taxNow = capitalGainsTax(pos, tpRules).tax;
        let best: { p: HarvestPosition; q: number; e: ReturnType<typeof evaluate> } | null = null;
        for (const p of sellable) {
          if (used.has(p.key)) continue;
          const segs = segments(p, day);
          for (const q of candidateQuantities(segs, pos, tpRules)) {
            const e = evaluate(segs, q, p.price, pos, taxNow, tpRules, charges, mode);
            if (mode === "BOOK_LOSS" && e.g.st + e.g.lt >= 0) continue;
            if (mode === "USE_EXEMPTION" && (e.futureTaxAvoided <= 0 || e.taxSaved < -0.5)) continue;
            if (!best || e.net > best.e.net + 1e-9 || (Math.abs(e.net - best.e.net) < 1e-9 && q < best.q)) best = { p, q, e };
          }
        }
        if (!best || best.e.net < minBenefit) return;
        const { p, q, e } = best;
        used.add(p.key);
        pos = e.next;
        suggestions.push({
          positionKey: p.key,
          taxpayer: tp.key,
          brokerAccountId: p.brokerAccountId,
          account: p.account,
          symbol: p.symbol,
          isin: p.isin,
          kind: mode,
          quantity: q,
          price: p.price,
          value: round2(q * p.price),
          stGain: round2(e.g.st),
          ltGain: round2(e.g.lt),
          taxSaved: round2(e.taxSaved),
          futureTaxAvoided: round2(e.futureTaxAvoided),
          charges: round2(e.cost),
          netBenefit: round2(e.net),
          gapRisk1pct: round2(q * p.price * 0.01),
          noOrders: p.noOrders,
        });
      }
    };
    run("BOOK_LOSS");
    if (useExemption) run("USE_EXEMPTION");

    const after = capitalGainsTax(pos, tpRules);
    const sum = (k: "taxSaved" | "futureTaxAvoided" | "charges" | "netBenefit") => round2(suggestions.reduce((s, x) => s + x[k], 0));
    return {
      key: tp.key,
      name: tp.name,
      pan: tp.pan,
      realised: tp.realised,
      realisedNote: tp.realisedNote,
      adjust: tp.adjust,
      start,
      surcharge: tpRules.surcharge,
      unrealised: {
        stGain: round2(unrealised.stGain),
        stLoss: round2(unrealised.stLoss),
        ltGain: round2(unrealised.ltGain),
        ltLoss: round2(unrealised.ltLoss),
      },
      before,
      after,
      afterPosition: { st: round2(pos.st), lt: round2(pos.lt) },
      suggestions,
      taxSaved: round2(before.tax - after.tax),
      futureTaxAvoided: sum("futureTaxAvoided"),
      charges: sum("charges"),
      netBenefit: round2(before.tax - after.tax + sum("futureTaxAvoided") - sum("charges")),
    };
  });

  // Term changes before 31 March: wait to sell a short-term gain, or book a short-term loss first.
  const fyEnd = taxYearEnd(day);
  const deadlines: DeadlineItem[] = [];
  const byKey = new Map(plans.map((p) => [p.key, p]));
  for (const l of lots) {
    if (l.term !== "ST" || !l.longTermFrom || l.longTermFrom > fyEnd || l.price <= 0) continue;
    const tp = byKey.get(l.taxpayer);
    const k = (1 + (tp?.surcharge ?? rules.surcharge)) * (1 + rules.cess);
    if (l.gain > 0) {
      deadlines.push({ taxpayer: l.taxpayer, account: l.account, symbol: l.symbol, kind: "WAIT_FOR_LONG_TERM", quantity: l.quantity, gain: l.gain, longTermFrom: l.longTermFrom, taxDifference: round2(l.gain * (rules.stRate - rules.ltRate) * k) });
    } else if (l.gain < 0) {
      deadlines.push({ taxpayer: l.taxpayer, account: l.account, symbol: l.symbol, kind: "BOOK_LOSS_BEFORE_LONG_TERM", quantity: l.quantity, gain: l.gain, longTermFrom: l.longTermFrom, taxDifference: round2(-l.gain * (rules.stRate - rules.ltRate) * k) });
    }
  }
  deadlines.sort((a, b) => a.longTermFrom.localeCompare(b.longTermFrom));

  const total = (f: (p: TaxpayerPlan) => number) => round2(plans.reduce((s, p) => s + f(p), 0));
  return {
    asOf: day,
    rules,
    taxpayers: plans,
    lots,
    blocked,
    deadlines,
    fyEnd,
    warnings,
    positions,
    totals: {
      before: total((p) => p.before.tax),
      after: total((p) => p.after.tax),
      taxSaved: total((p) => p.taxSaved),
      futureTaxAvoided: total((p) => p.futureTaxAvoided),
      charges: total((p) => p.charges),
      netBenefit: total((p) => p.netBenefit),
    },
  };
}
