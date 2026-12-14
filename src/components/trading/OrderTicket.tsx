"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui";
import { PRODUCT_LABELS, PRODUCT_TYPES, validateTicket } from "@/lib/trading/angelRules";
import { formatINR } from "@/lib/format";
import { findInstruments, submitOrder, type TicketState } from "@/app/(app)/broker-hub/trade/actions";
import type { InstrumentOption, TradeAccount } from "@/server/data/trading";

const field = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand-blue focus:outline-none";
const labelCls = "mb-1 block text-xs font-medium text-muted";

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
export function OrderTicket({ accounts, preset, compact = false }: { accounts: TradeAccount[]; preset?: TicketPreset; compact?: boolean }) {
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

  return (
    <form action={action} className="space-y-4">
      <div className={compact ? "grid gap-3" : "grid gap-4 sm:grid-cols-2"}>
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
        <div>
          <span className={labelCls}>Side</span>
          <div className="grid grid-cols-2 gap-2">
            {(["BUY", "SELL"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSide(s)}
                className={`h-10 rounded-lg border text-sm font-semibold ${
                  side === s
                    ? s === "BUY"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                      : "border-red-400 bg-red-50 text-red-600"
                    : "border-line bg-white text-muted"
                }`}
              >
                {s === "BUY" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <input type="hidden" name="side" value={side} />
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
          <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white shadow-card">
            {options.map((o) => (
              <li key={`${o.exchange}-${o.token}`}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm">
        <span className="text-muted">
          Limit order, valid for the day.{" "}
          {value > 0 && <span className="font-semibold text-ink">Order value {formatINR(value)}</span>}
        </span>
        <Button type="submit" disabled={pending || !instrument || problems.length > 0 || !quantity || !price}>
          {pending ? "Submitting..." : `${side === "BUY" ? "Buy" : "Sell"} ${instrument?.symbol ?? ""}`.trim()}
        </Button>
      </div>

      {problems.length > 0 && <p className="text-sm text-amber-700">{problems.join(" ")}</p>}
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </form>
  );
}
