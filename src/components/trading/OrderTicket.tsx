"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";

import { PRODUCT_LABELS, PRODUCT_TYPES, marketClosedReason, priceBandProblem, validateTicket } from "@/lib/trading/angelRules";
import { formatINR } from "@/lib/format";
import { findInstruments, submitOrder, type TicketState } from "@/app/(app)/broker-hub/trade/actions";
import type { QuoteView } from "@/server/data/market";
import type { InstrumentOption, TradeAccount } from "@/server/data/trading";

import { fieldClass as field, labelClass as labelCls } from "@/components/ui/form";

export interface TicketPreset {
  instrument: InstrumentOption;
  side: "BUY" | "SELL";
  price?: number;
  quantity?: number;
}

/** Round a price to the instrument's tick size, for prefilling the limit price. */
function toTick(price: number, tick: number): string {
  if (!(price > 0)) return "";
  const t = tick > 0 ? tick : 0.05;
  return (Math.round(price / t) * t).toFixed(2);
}

/**
 * Limit order ticket. With a preset (from the Trade screen's Buy / Sell
 * buttons) the symbol, side and price start filled in; remount it with a new
 * key to load another preset.
 */
export function OrderTicket({ accounts, preset, compact = false, quote = null }: { accounts: TradeAccount[]; preset?: TicketPreset; compact?: boolean; quote?: QuoteView | null }) {
  const [state, action, pending] = useActionState<TicketState, FormData>(submitOrder, {});
  const [query, setQuery] = useState(preset?.instrument.symbol ?? "");
  const [options, setOptions] = useState<InstrumentOption[]>([]);
  const [instrument, setInstrument] = useState<InstrumentOption | null>(preset?.instrument ?? null);
  const [side, setSide] = useState<"BUY" | "SELL">(preset?.side ?? "BUY");
  const [productType, setProductType] = useState("DELIVERY");
  const [quantity, setQuantity] = useState(preset?.quantity ? String(preset.quantity) : "");
  const [price, setPrice] = useState(preset?.price ? toTick(preset.price, preset.instrument.tickSize) : "");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const searchSeq = useRef(0);

  useEffect(() => {
    if (instrument && query === instrument.symbol) return;
    const seq = ++searchSeq.current;
    const timer = setTimeout(async () => {
      const found = query.trim().length >= 2 ? await findInstruments(query) : [];
      if (seq === searchSeq.current) setOptions(found);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, instrument]);

  useEffect(() => {
    if (state.ok) {
      setQuantity("");
      setPrice("");
    }
  }, [state]);

  const products = instrument ? PRODUCT_TYPES[instrument.segment] : PRODUCT_TYPES.EQUITY_CASH;
  useEffect(() => {
    if (!products.includes(productType)) setProductType(products[0]);
  }, [products, productType]);

  const account = accounts.find((a) => a.id === accountId);
  const value = Number(quantity) * Number(price);
  const problems = useMemo(
    () =>
      instrument && quantity && price
        ? validateTicket({
            segment: instrument.segment,
            productType,
            quantity: Number(quantity),
            limitPrice: Number(price),
            lotSize: instrument.lotSize,
            tickSize: instrument.tickSize,
          })
        : [],
    [instrument, productType, quantity, price],
  );

  // What the ticket can check before sending. The office PC repeats every
  // check, and the Control Panel approval rules run when the order is placed.
  const funds = account ? account.netMargin || account.availableCash : 0;
  const closed = instrument ? marketClosedReason(instrument.exchange) : null;
  const sameQuote = quote && instrument && quote.exchange === instrument.exchange && quote.token === instrument.token;
  const band = sameQuote && Number(price) > 0 && quote.upperCircuit > 0 ? priceBandProblem(Number(price), quote.lowerCircuit, quote.upperCircuit) : null;
  const checks: { label: string; ok: boolean | null }[] = instrument && Number(quantity) > 0 && Number(price) > 0
    ? [
        { label: "Limit order, valid for the day", ok: true },
        { label: problems.length ? problems[0] : "Lot and tick size", ok: problems.length === 0 },
        { label: closed ?? "Exchange open", ok: closed === null },
        ...(sameQuote ? [{ label: band ?? "Inside today's circuit limits", ok: band === null }] : []),
        ...(side === "BUY" && account
          ? [{ label: value <= funds ? `Angel funds cover it (${formatINR(funds)})` : `Angel funds short: ${formatINR(funds)} available`, ok: value <= funds }]
          : []),
      ]
    : [];

  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-full bg-slate-900/[0.05] p-1">
        {(["BUY", "SELL"] as const).map((sd) => (
          <button
            key={sd}
            type="button"
            onClick={() => setSide(sd)}
            className={`h-9 rounded-full text-sm font-semibold transition-colors ${
              side === sd ? (sd === "BUY" ? "bg-emerald-500 text-white shadow-button" : "bg-red-500 text-white shadow-button") : "text-muted hover:text-ink"
            }`}
          >
            {sd === "BUY" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>
      <input type="hidden" name="side" value={side} />
      <div className="grid gap-3">
        <div>
          <label className={labelCls} htmlFor="account">Account</label>
          <select id="account" name="account" className={field} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          {account && (
            <p className="mt-1 text-xs text-muted">
              Angel funds available {formatINR(account.netMargin || account.availableCash)}
              {account.lastSyncedAt ? "" : " (not synced yet)"}
            </p>
          )}
        </div>
      </div>

      <div className="relative">
        <label className={labelCls} htmlFor="symbol">Symbol</label>
        <input
          id="symbol"
          className={field}
          autoComplete="off"
          placeholder="Type at least 2 letters, e.g. SBIN or NIFTY"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setInstrument(null);
          }}
        />
        {!instrument && options.length > 0 && (
          <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-card shadow-card">
            {options.map((o) => (
              <li key={`${o.exchange}-${o.token}`}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-raised"
                  onClick={() => {
                    setInstrument(o);
                    setQuery(o.symbol);
                    setOptions([]);
                  }}
                >
                  <span className="font-medium text-ink">{o.symbol}</span>
                  <span className="text-xs text-muted">
                    {o.exchange}
                    {o.expiry ? ` · ${o.expiry}` : ""}
                    {o.lotSize > 1 ? ` · lot ${o.lotSize}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {instrument && (
          <p className="mt-1 text-xs text-muted">
            {instrument.name} · {instrument.exchange} · lot {instrument.lotSize} · tick {instrument.tickSize}
          </p>
        )}
        <input type="hidden" name="exchange" value={instrument?.exchange ?? ""} />
        <input type="hidden" name="token" value={instrument?.token ?? ""} />
      </div>

      <div className={compact ? "grid grid-cols-2 gap-3" : "grid gap-4 sm:grid-cols-3"}>
        <div>
          <label className={labelCls} htmlFor="productType">Product</label>
          <select id="productType" name="productType" className={field} value={productType} onChange={(e) => setProductType(e.target.value)}>
            {products.map((p) => (
              <option key={p} value={p}>{PRODUCT_LABELS[p] ?? p}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="quantity">Quantity</label>
          <input id="quantity" name="quantity" className={field} inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </div>
        <div>
          <label className={labelCls} htmlFor="price">Limit price</label>
          <input id="price" name="price" className={field} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
      </div>

      {checks.length > 0 && (
        <ul className="space-y-1.5 rounded-xl bg-raised px-4 py-3 text-[12.5px]" aria-label="Checks before sending">
          {checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2">
              <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${c.ok ? "bg-emerald-500" : "bg-amber-500"}`} aria-hidden>
                {c.ok ? "✓" : "!"}
              </span>
              <span className={c.ok ? "text-muted" : "font-medium text-amber-700"}>{c.label}</span>
            </li>
          ))}
          <li className="pl-6 text-[11.5px] text-muted">Approval rules from the Control Panel are applied when you place it.</li>
        </ul>
      )}

      <div className="flex items-center justify-between text-sm">
        <span className="text-muted">Order value</span>
        <span className="font-semibold tabular-nums text-ink">{value > 0 ? formatINR(value) : "–"}</span>
      </div>

      <button
        type="submit"
        disabled={pending || !instrument || problems.length > 0 || !quantity || !price}
        className={`h-12 w-full rounded-2xl text-[15px] font-semibold text-white shadow-button transition active:scale-[0.98] disabled:opacity-45 ${side === "BUY" ? "bg-emerald-500 hover:bg-emerald-600" : "bg-red-500 hover:bg-red-600"}`}
      >
        {pending ? "Sending to the office PC..." : `${side === "BUY" ? "Buy" : "Sell"} ${instrument?.symbol ?? ""}`.trim()}
      </button>

            {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
