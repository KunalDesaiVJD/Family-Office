"use client";

import { read } from "@/lib/read/readClient";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";

import { placeMultiAccountOrder } from "@/app/(app)/broker-hub/stock/actions";
import { SidePanel } from "@/components/ui/SidePanel";
import { formatINR, formatNumber } from "@/lib/format";
import { fifoSale } from "@/lib/portfolio/holdingLots";
import type { AccountHolding } from "@/server/data/familyHoldings";

export type Side = "BUY" | "SELL";

/** An account the order may go to, with what it already holds of this stock. */
export interface OrderAccount {
  id: string;
  label: string;
  holding: AccountHolding | null;
}

export interface QuickOrderRequest {
  side: Side;
  /** Sell everything held in the accounts in scope. */
  exit?: boolean;
  base: string;
  symbol: string;
  exchange: string;
  token: string;
  tickSize: number;
  ltp: number;
  /** "family" lets the user split across accounts; otherwise the accounts are fixed. */
  scope: "family" | "member" | "account";
  accounts: OrderAccount[];
}

type Mode = "each" | "split" | "all" | "long" | "custom";

const roundTick = (v: number, tick: number) => (tick > 0 ? Math.round(v / tick) * tick : v);
const toFixedTick = (v: number, tick: number) => roundTick(v, tick).toFixed(tick < 0.05 ? 4 : 2);

/** Long-term quantity of an account for a sale today (oldest shares go first). */
function longQty(h: AccountHolding | null, saleDate: string): number {
  if (!h) return 0;
  // Shares with no buy date come first and are not known to be long-term.
  if (h.unknownQuantity > 0) return 0;
  return fifoSale(h.lots, 0, h.quantity, saleDate, 0).longQuantity;
}

/**
 * Buy or sell one stock in one or more family accounts, in as few taps as
 * Angel or Dhan: price starts at the last price, quantity starts at what the
 * scope implies, Enter sends. Every order goes through the office PC.
 */
export function QuickOrder({ request, saleDate, onClose }: { request: QuickOrderRequest | null; saleDate: string; onClose: () => void }) {
  if (!request) return null;
  return <QuickOrderBody key={`${request.base}|${request.side}|${request.exit ? 1 : 0}`} request={request} saleDate={saleDate} onClose={onClose} />;
}

function QuickOrderBody({ request, saleDate, onClose }: { request: QuickOrderRequest; saleDate: string; onClose: () => void }) {
  const { tickSize: tick } = request;
  const [side, setSide] = useState<Side>(request.side);
  const sell = side === "SELL";
  const held = request.accounts.filter((a) => (a.holding?.quantity ?? 0) > 0);
  const family = request.scope === "family";

  const initialTicked = () => {
    if (!family) return new Set(request.accounts.map((a) => a.id));
    return new Set((held.length ? held : request.accounts).map((a) => a.id));
  };
  const initialMode = (): Mode => (request.exit ? "all" : family ? (sell ? "split" : "each") : sell ? "all" : "each");

  const [ticked, setTicked] = useState<Set<string>>(initialTicked);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [amount, setAmount] = useState("");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [price, setPrice] = useState(toFixedTick(request.ltp, tick));
  const editedRef = useRef(false);
  const setPriceEdited = (v: boolean) => {
    editedRef.current = v;
  };
  const [ltp, setLtp] = useState(request.ltp);
  const [product, setProduct] = useState<"DELIVERY" | "INTRADAY">("DELIVERY");
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const qtyRef = useRef<HTMLInputElement>(null);

  // Fresh price from the office PC when the panel opens.
  useEffect(() => {
    let alive = true;
    read("stockQuote", request.exchange, request.token, request.symbol, request.base)
      .then((q) => {
        if (!alive || !q.ltp) return;
        setLtp(q.ltp);
        if (!editedRef.current) setPrice(toFixedTick(q.ltp, tick));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [request.exchange, request.token, request.symbol, request.base, tick]);

  useEffect(() => {
    if (mode === "each" || mode === "split") qtyRef.current?.focus();
  }, [mode]);

  const legs = useMemo(() => {
    const chosen = request.accounts.filter((a) => ticked.has(a.id));
    const n = Number(amount) || 0;
    const qty = new Map<string, number>();
    if (mode === "custom") {
      for (const a of chosen) qty.set(a.id, Math.max(0, Math.floor(Number(custom[a.id]) || 0)));
    } else if (mode === "all") {
      for (const a of chosen) qty.set(a.id, a.holding?.quantity ?? 0);
    } else if (mode === "long") {
      for (const a of chosen) qty.set(a.id, longQty(a.holding, saleDate));
    } else if (mode === "each") {
      for (const a of chosen) qty.set(a.id, Math.floor(n));
    } else {
      // Split a total in proportion to what each account holds (equally when
      // none holds it). Remainders go to the largest shares.
      let weights = chosen.map((a) => a.holding?.quantity ?? 0);
      if (!weights.some((w) => w > 0)) weights = chosen.map(() => 1);
      const sum = weights.reduce((t, w) => t + w, 0) || 1;
      const raw = weights.map((w) => (n * w) / sum);
      const base = raw.map((r) => Math.floor(r));
      let left = Math.floor(n) - base.reduce((t, b) => t + b, 0);
      const order = raw.map((r, i) => [r - base[i], i] as const).sort((x, y) => y[0] - x[0]);
      for (const [, i] of order) {
        if (left <= 0) break;
        base[i] += 1;
        left -= 1;
      }
      chosen.forEach((a, i) => qty.set(a.id, base[i]));
    }
    return chosen.map((a) => ({ account: a, quantity: qty.get(a.id) ?? 0 }));
  }, [request.accounts, ticked, amount, mode, custom, saleDate]);

  const limit = Number(price);
  const totalQty = legs.reduce((t, l) => t + l.quantity, 0);
  const sending = legs.filter((l) => l.quantity > 0);
  const tax = sell
    ? sending.reduce(
        (t, l) => {
          const h = l.account.holding;
          if (!h) return t;
          const s = fifoSale(h.lots, h.unknownQuantity, l.quantity, saleDate, limit || ltp);
          return { long: t.long + s.longQuantity, short: t.short + s.shortQuantity, unknown: t.unknown + s.unknownQuantity, lg: t.lg + s.longGain, sg: t.sg + s.shortGain };
        },
        { long: 0, short: 0, unknown: 0, lg: 0, sg: 0 },
      )
    : null;

  const problems: string[] = [];
  if (!(limit > 0)) problems.push("Enter a limit price.");
  else if (tick > 0 && Math.abs(limit / tick - Math.round(limit / tick)) > 1e-6) problems.push(`Price must be in steps of ${tick}.`);
  if (sell) for (const l of sending) if (l.quantity > (l.account.holding?.quantity ?? 0)) problems.push(`${l.account.label} holds only ${formatNumber(l.account.holding?.quantity ?? 0)}.`);
  const canSend = sending.length > 0 && problems.length === 0 && !pending && !result?.ok;

  const send = () => {
    if (!canSend) return;
    setResult(null);
    start(async () => {
      const r = await placeMultiAccountOrder({
        exchange: request.exchange,
        token: request.token,
        side,
        productType: product,
        price: limit,
        legs: sending.map((l) => ({ brokerAccountId: l.account.id, quantity: l.quantity })),
        source: "Family Members",
      }).catch(() => ({ error: "Could not reach the portal. Nothing was sent." }));
      setResult(r);
    });
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      send();
    }
  };

  const nudge = (pct: number) => {
    setPriceEdited(true);
    setPrice(toFixedTick(ltp * (1 + pct / 100), tick));
  };

  const chip = (m: Mode, label: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      className={`h-8 rounded-full px-3 text-[13px] font-semibold ring-1 ${mode === m ? "bg-brand-blue text-white ring-brand-blue" : "text-ink ring-line hover:bg-raised"}`}
    >
      {label}
    </button>
  );

  const accent = sell ? "bg-down" : "bg-up";
  const title = `${sell ? "Sell" : "Buy"} ${request.base}`;
  const scopeNote =
    request.scope === "family"
      ? "Choose the accounts. Orders go to Angel from the office PC only."
      : `Only ${request.accounts.length === 1 ? request.accounts[0].label : "this member's accounts"}. Orders go to Angel from the office PC only.`;

  return (
    <SidePanel open onClose={onClose} title={title} description={scopeNote}>
      <div className="space-y-5" onKeyDown={onKey}>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-raised p-1">
          {(["BUY", "SELL"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSide(s);
                setResult(null);
                if (s === "BUY" && (mode === "all" || mode === "long")) setMode("each");
              }}
              className={`h-10 rounded-full text-sm font-semibold ${side === s ? `${s === "SELL" ? "bg-down" : "bg-up"} text-white` : "text-muted"}`}
            >
              {s === "BUY" ? "Buy" : "Sell"}
            </button>
          ))}
        </div>

        <div>
          <div className="flex items-end justify-between">
            <label htmlFor="qo-price" className="text-xs font-medium text-muted">
              Limit price
            </label>
            <span className="text-xs text-muted">LTP {formatNumber(ltp, 2)}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <button type="button" aria-label="One tick lower" onClick={() => { setPriceEdited(true); setPrice(toFixedTick((Number(price) || ltp) - tick, tick)); }} className="h-11 w-11 shrink-0 rounded-xl bg-raised text-lg text-ink">
              −
            </button>
            <input
              id="qo-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => {
                setPriceEdited(true);
                setPrice(e.target.value);
              }}
              className="h-11 min-w-0 flex-1 rounded-xl bg-raised px-3 text-center text-[17px] font-semibold tabular-nums text-ink outline-none ring-1 ring-line focus:ring-brand-blue"
            />
            <button type="button" aria-label="One tick higher" onClick={() => { setPriceEdited(true); setPrice(toFixedTick((Number(price) || ltp) + tick, tick)); }} className="h-11 w-11 shrink-0 rounded-xl bg-raised text-lg text-ink">
              +
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 text-[13px]">
            <button type="button" onClick={() => nudge(0)} className="h-8 rounded-full px-3 font-medium text-ink ring-1 ring-line hover:bg-raised">
              At LTP
            </button>
            <button type="button" onClick={() => nudge(sell ? -0.5 : 0.5)} className="h-8 rounded-full px-3 font-medium text-ink ring-1 ring-line hover:bg-raised" title="A limit price a little through the market, so it fills quickly">
              Fill fast ({sell ? "−" : "+"}0.5%)
            </button>
            <span className="ml-auto inline-flex gap-1 rounded-full bg-raised p-0.5">
              {(["DELIVERY", "INTRADAY"] as const).map((p) => (
                <button key={p} type="button" onClick={() => setProduct(p)} className={`h-7 rounded-full px-2.5 text-xs font-semibold ${product === p ? "bg-card text-ink shadow-sm" : "text-muted"}`}>
                  {p === "DELIVERY" ? "Delivery" : "Intraday"}
                </button>
              ))}
            </span>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-muted">Quantity</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {(family || sell) && chip("each", family ? "Same qty each" : "Enter qty")}
            {family && chip("split", sell ? "Split total by holding" : "Split total")}
            {sell && chip("all", "Exit all")}
            {sell && chip("long", "Long-term only")}
          </div>
          {(mode === "each" || mode === "split") && (
            <input
              ref={qtyRef}
              inputMode="numeric"
              placeholder={mode === "split" ? "Total shares" : family ? "Shares per account" : "Shares"}
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              className="mt-2 h-11 w-full rounded-xl bg-raised px-3 text-[17px] font-semibold tabular-nums text-ink outline-none ring-1 ring-line focus:ring-brand-blue"
            />
          )}
        </div>

        {request.accounts.length === 1 && !family ? (
          <p className="-mt-2 text-xs text-muted">
            {request.accounts[0].label} · {request.accounts[0].holding ? `holds ${formatNumber(request.accounts[0].holding.quantity)}` : "holds none"}
            {mode === "all" || mode === "long" ? ` · selling ${formatNumber(totalQty)}` : ""}
          </p>
        ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl ring-1 ring-line">
          {request.accounts.map((a) => {
            const leg = legs.find((l) => l.account.id === a.id);
            const on = ticked.has(a.id);
            const h = a.holding;
            const lt = longQty(h, saleDate);
            return (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2.5">
                {family && (
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={`Include ${a.label}`}
                    onChange={() =>
                      setTicked((s) => {
                        const n = new Set(s);
                        if (n.has(a.id)) n.delete(a.id);
                        else n.add(a.id);
                        return n;
                      })
                    }
                    className="h-5 w-5 shrink-0 accent-[var(--color-brand-blue,#2563eb)]"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{a.label}</span>
                  <span className="block text-xs text-muted">
                    {h ? `Holds ${formatNumber(h.quantity)}${sell ? ` · long-term ${formatNumber(lt)}` : ""}` : "Holds none"}
                  </span>
                </span>
                <input
                  inputMode="numeric"
                  aria-label={`Shares for ${a.label}`}
                  disabled={!on}
                  value={on ? String(leg?.quantity ?? 0) : ""}
                  onChange={(e) => {
                    const next: Record<string, string> = {};
                    for (const l of legs) next[l.account.id] = String(l.quantity);
                    next[a.id] = e.target.value.replace(/\D/g, "");
                    setCustom(next);
                    setMode("custom");
                  }}
                  className="h-9 w-24 shrink-0 rounded-lg bg-raised px-2 text-right text-sm font-semibold tabular-nums text-ink outline-none ring-1 ring-line focus:ring-brand-blue disabled:opacity-40"
                />
              </li>
            );
          })}
        </ul>
        )}

        {tax && totalQty > 0 && (
          <p className="rounded-xl bg-raised px-3 py-2.5 text-xs leading-5 text-muted">
            For tax (oldest shares go first): {formatNumber(tax.long)} long-term
            {tax.long ? `, gain ${formatINR(tax.lg)}` : ""} · {formatNumber(tax.short)} short-term
            {tax.short ? `, gain ${formatINR(tax.sg)}` : ""}
            {tax.unknown ? ` · ${formatNumber(tax.unknown)} with no buy date on record` : ""}.
          </p>
        )}

        {problems.length > 0 && sending.length > 0 && <p className="text-sm text-down">{problems[0]}</p>}
        {result?.error && <p className="text-sm text-down">{result.error}</p>}
        {result?.ok && <p className="text-sm text-up">{result.ok}</p>}

        <button
          type="button"
          onClick={result?.ok ? onClose : send}
          disabled={!result?.ok && !canSend}
          className={`h-12 w-full rounded-2xl text-[15px] font-semibold text-white disabled:opacity-40 ${result?.ok ? "bg-brand-blue" : accent}`}
        >
          {result?.ok
            ? "Done"
            : pending
              ? "Sending to the office PC…"
              : totalQty === 0
                ? "Enter quantity"
                : `${sell ? "Sell" : "Buy"} ${formatNumber(totalQty)} in ${sending.length} account${sending.length === 1 ? "" : "s"}${limit > 0 && totalQty ? ` · ${formatINR(totalQty * limit)}` : ""}`}
        </button>
        <p className="hidden text-center text-xs text-muted md:block">Enter sends · Esc closes</p>
      </div>
    </SidePanel>
  );
}
