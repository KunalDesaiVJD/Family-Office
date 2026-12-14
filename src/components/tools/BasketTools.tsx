"use client";

import { useActionState, useState, useTransition } from "react";

import { Button } from "@/components/ui";
import {
  addBasketLeg,
  createBasket,
  estimateBasket,
  submitBasket,
  type AccountEstimate,
  type BasketState,
} from "@/app/(app)/broker-hub/baskets/actions";
import { formatINR } from "@/lib/format";
import { PRODUCT_LABELS, PRODUCT_TYPES } from "@/lib/trading/angelRules";
import type { InstrumentOption } from "@/server/data/trading";
import type { ToolAccount } from "@/server/data/tradingTools";
import { InstrumentPicker, fieldCls, labelCls } from "./InstrumentPicker";

function Result({ state }: { state: BasketState }) {
  return (
    <>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
    </>
  );
}

export function CreateBasketForm() {
  const [state, action, pending] = useActionState<BasketState, FormData>(createBasket, {});
  return (
    <form action={action} className="space-y-2">
      <div className="flex gap-2">
        <input name="name" className={fieldCls} placeholder="Basket name, e.g. Nifty hedge" maxLength={80} />
        <Button type="submit" disabled={pending}>Create</Button>
      </div>
      <Result state={state} />
    </form>
  );
}

export function AddLegForm({ basketId, accounts }: { basketId: string; accounts: ToolAccount[] }) {
  const [instrument, setInstrument] = useState<InstrumentOption | null>(null);
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [product, setProduct] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [state, setState] = useState<BasketState>({});
  const [pending, start] = useTransition();
  const products = instrument ? PRODUCT_TYPES[instrument.segment] : PRODUCT_TYPES.EQUITY_CASH;
  const productType = products.includes(product) ? product : products[0];

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className={labelCls} htmlFor={`leg-acc-${basketId}`}>Account</label>
          <select id={`leg-acc-${basketId}`} className={fieldCls} value={account} onChange={(e) => setAccount(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        <div className="lg:col-span-2">
          <span className={labelCls}>Symbol</span>
          <InstrumentPicker value={instrument} onChange={setInstrument} placeholder="Share, future or option, e.g. NIFTY" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <span className={labelCls}>Side</span>
          <div className="grid grid-cols-2 gap-2">
            {(["BUY", "SELL"] as const).map((s) => (
              <button key={s} type="button" onClick={() => setSide(s)} className={`h-10 rounded-lg border text-sm font-semibold ${side === s ? (s === "BUY" ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-red-400 bg-red-50 text-red-600") : "border-line text-muted"}`}>
                {s === "BUY" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor={`leg-prod-${basketId}`}>Product</label>
          <select id={`leg-prod-${basketId}`} className={fieldCls} value={productType} onChange={(e) => setProduct(e.target.value)}>
            {products.map((p) => <option key={p} value={p}>{PRODUCT_LABELS[p] ?? p}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor={`leg-qty-${basketId}`}>Quantity</label>
          <input id={`leg-qty-${basketId}`} className={fieldCls} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div>
          <label className={labelCls} htmlFor={`leg-px-${basketId}`}>Limit price</label>
          <input id={`leg-px-${basketId}`} className={fieldCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div className="flex items-end">
          <Button
            type="button"
            className="w-full"
            disabled={pending || !instrument || !qty || !price}
            onClick={() =>
              start(async () => {
                const res = await addBasketLeg({
                  basketId,
                  brokerAccountId: account,
                  exchange: instrument!.exchange,
                  token: instrument!.token,
                  side,
                  productType,
                  quantity: Number(qty),
                  limitPrice: Number(price),
                });
                setState(res);
                if (res.ok) {
                  setQty("");
                  setPrice("");
                }
              })
            }
          >
            {pending ? "Adding..." : "Add order"}
          </Button>
        </div>
      </div>
      <Result state={state} />
    </div>
  );
}

export function EstimatePanel({ basketId, accountLabels }: { basketId: string; accountLabels: Record<string, string> }) {
  const [rows, setRows] = useState<AccountEstimate[] | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => start(async () => setRows(await estimateBasket(basketId)))}>
        {pending ? "Asking Angel..." : "Estimate margin and charges"}
      </Button>
      {rows?.map((r) => (
        <div key={r.account} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <div className="font-medium text-ink">{accountLabels[r.account] ?? r.account}</div>
          {r.answer.ok ? (
            <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1 text-muted">
              <span>Trade value <b className="text-ink">{formatINR(r.answer.result.tradeValue)}</b></span>
              <span>Margin needed <b className="text-ink">{r.answer.result.marginRequired === null ? "not available" : formatINR(r.answer.result.marginRequired)}</b></span>
              <span>Charges <b className="text-ink">{r.answer.result.charges === null ? "not available" : formatINR(r.answer.result.charges)}</b></span>
              {r.answer.result.chargeBreakup.length > 0 && (
                <span className="w-full text-xs">{r.answer.result.chargeBreakup.map((b) => `${b.name} ${formatINR(b.amount)}`).join(" · ")}</span>
              )}
              {r.answer.result.notes.map((n) => <span key={n} className="w-full text-xs text-amber-700">{n}</span>)}
            </div>
          ) : (
            <p className="mt-1 text-red-600">{r.answer.error}</p>
          )}
        </div>
      ))}
    </div>
  );
}

export function SubmitBasketButton({ basketId, count }: { basketId: string; count: number }) {
  const [state, action, pending] = useActionState<BasketState, FormData>(submitBasket, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="basketId" value={basketId} />
      <Button type="submit" disabled={pending || count === 0}>{pending ? "Sending..." : `Send ${count} order${count === 1 ? "" : "s"}`}</Button>
      <Result state={state} />
    </form>
  );
}
