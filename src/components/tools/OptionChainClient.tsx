"use client";

import { read } from "@/lib/read/readClient";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";

import { Badge, Button, Card } from "@/components/ui";
import type { ChainAnswer } from "@/app/(app)/broker-hub/option-chain/actions";
import { addBasketLeg } from "@/app/(app)/broker-hub/baskets/actions";
import { formatDateTime, formatNumber } from "@/lib/format";
import type { ChainLeg } from "@/lib/trading/optionChain";
import type { ToolAccount, Underlying } from "@/server/data/tradingTools";
import { fieldCls, labelCls } from "./InstrumentPicker";

const fmt = (n: number | null | undefined, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : formatNumber(n, d));
const compact = (n: number) => formatNumber(n);

function OiCell({ oi, max, side }: { oi: number; max: number; side: "call" | "put" }) {
  const pct = max > 0 ? Math.round((oi / max) * 100) : 0;
  return (
    <div className="relative min-w-20">
      <div
        className={`absolute inset-y-0 ${side === "call" ? "right-0 bg-red-100" : "left-0 bg-emerald-100"} rounded`}
        style={{ width: `${pct}%` }}
        aria-hidden
      />
      <span className="relative px-1 tabular-nums">{oi ? compact(oi) : "–"}</span>
    </div>
  );
}

interface Pick {
  leg: ChainLeg;
}

export function OptionChainClient({
  underlyings,
  accounts,
  baskets,
  initialName,
}: {
  underlyings: Underlying[];
  accounts: ToolAccount[];
  baskets: { id: string; name: string }[];
  /** Underlying to open first, e.g. from the watchlist's options quick list. */
  initialName?: string;
}) {
  const [name, setName] = useState(underlyings.find((u) => u.name === initialName?.toUpperCase())?.name ?? underlyings.find((u) => u.name === "NIFTY")?.name ?? underlyings[0]?.name ?? "");
  const underlying = underlyings.find((u) => u.name === name) ?? null;
  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiry, setExpiry] = useState("");
  const [width, setWidth] = useState(10);
  const [greeks, setGreeks] = useState(false);
  const [auto, setAuto] = useState(false);
  const [answer, setAnswer] = useState<ChainAnswer | null>(null);
  const [loading, startLoading] = useTransition();
  const [pick, setPick] = useState<Pick | null>(null);

  useEffect(() => {
    if (!underlying) return;
    let live = true;
    read("fetchExpiries", underlying.name, underlying.exchange).then((list) => {
      if (!live) return;
      setExpiries(list);
      setExpiry(list[0] ?? "");
    });
    return () => {
      live = false;
    };
  }, [underlying]);

  const load = useCallback(() => {
    if (!underlying || !expiry) return;
    startLoading(async () => setAnswer(await read("fetchOptionChain", underlying.name, underlying.exchange, expiry, width)));
  }, [underlying, expiry, width]);

  useEffect(() => {
    if (expiry) load();
  }, [expiry, load]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [auto, load]);

  const maxOi = useMemo(() => {
    if (!answer?.ok) return { call: 0, put: 0 };
    return {
      call: Math.max(0, ...answer.rows.map((r) => r.call?.oi ?? 0)),
      put: Math.max(0, ...answer.rows.map((r) => r.put?.oi ?? 0)),
    };
  }, [answer]);

  const spot = answer?.ok ? answer.spot : 0;
  const legButton = (leg: ChainLeg | null) =>
    leg ? (
      <button type="button" onClick={() => setPick({ leg })} className="font-semibold tabular-nums text-ink underline-offset-2 hover:text-brand-blue hover:underline">
        {fmt(leg.ltp)}
      </button>
    ) : (
      "–"
    );

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className={labelCls} htmlFor="oc-name">Underlying</label>
            <input
              id="oc-name"
              list="oc-names"
              className={fieldCls}
              value={name}
              onChange={(e) => setName(e.target.value.toUpperCase())}
            />
            <datalist id="oc-names">
              {underlyings.map((u) => (
                <option key={`${u.exchange}-${u.name}`} value={u.name}>{u.kind === "index" ? "Index" : "Stock"} · {u.exchange}</option>
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelCls} htmlFor="oc-expiry">Expiry</label>
            <select id="oc-expiry" className={fieldCls} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
              {expiries.map((e) => (
                <option key={e} value={e}>{e}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="oc-width">Strikes each side</label>
            <select id="oc-width" className={fieldCls} value={width} onChange={(e) => setWidth(Number(e.target.value))}>
              {[5, 10, 15, 20].map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <Button type="button" onClick={load} disabled={loading || !expiry} className="flex-1">
              {loading ? "Loading..." : "Refresh"}
            </Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted">
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Refresh every 15 seconds
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={greeks} onChange={(e) => setGreeks(e.target.checked)} /> Show gamma, theta and vega
          </label>
        </div>
      </Card>

      {answer && !answer.ok && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">{answer.error}</p>}

      {answer?.ok && (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Spot", `${fmt(answer.spot)} (${answer.spotChangePct >= 0 ? "+" : ""}${fmt(answer.spotChangePct)}%)`],
              ["At the money", fmt(answer.summary.atmStrike, 0)],
              ["Put-call ratio (OI)", fmt(answer.summary.pcr)],
              ["Max pain", fmt(answer.summary.maxPain, 0)],
              ["Call OI", compact(answer.summary.totalCallOi)],
              ["Put OI", compact(answer.summary.totalPutOi)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-line bg-white px-4 py-3 shadow-card">
                <div className="text-xs text-muted">{k}</div>
                <div className="mt-1 text-base font-semibold tabular-nums text-ink">{v}</div>
              </div>
            ))}
          </div>

          <Card padded={false} title={`${name} ${expiry}`} description={`Lot size ${answer.lotSize}. Prices as at ${formatDateTime(answer.fetchedAt)}. Tap a price to add that option to a basket.`}>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th colSpan={greeks ? 8 : 5} className="bg-red-50/40 px-2 py-2 text-center font-semibold">Calls</th>
                    <th className="px-2 py-2" />
                    <th colSpan={greeks ? 8 : 5} className="bg-emerald-50/40 px-2 py-2 text-center font-semibold">Puts</th>
                  </tr>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
                    <th className="px-2 py-2 text-right">OI</th>
                    <th className="px-2 py-2 text-right">Chg %</th>
                    {greeks && <th className="px-2 py-2 text-right">Vega</th>}
                    {greeks && <th className="px-2 py-2 text-right">Theta</th>}
                    {greeks && <th className="px-2 py-2 text-right">Gamma</th>}
                    <th className="px-2 py-2 text-right">IV</th>
                    <th className="px-2 py-2 text-right">Delta</th>
                    <th className="px-2 py-2 text-right">LTP</th>
                    <th className="px-2 py-2 text-center text-ink">Strike</th>
                    <th className="px-2 py-2 text-left">LTP</th>
                    <th className="px-2 py-2 text-left">Delta</th>
                    <th className="px-2 py-2 text-left">IV</th>
                    {greeks && <th className="px-2 py-2 text-left">Gamma</th>}
                    {greeks && <th className="px-2 py-2 text-left">Theta</th>}
                    {greeks && <th className="px-2 py-2 text-left">Vega</th>}
                    <th className="px-2 py-2 text-left">Chg %</th>
                    <th className="px-2 py-2 text-left">OI</th>
                  </tr>
                </thead>
                <tbody>
                  {answer.rows.map((r) => {
                    const atm = r.strike === answer.summary.atmStrike;
                    const callItm = spot > 0 && r.strike < spot;
                    const putItm = spot > 0 && r.strike > spot;
                    const c = r.call;
                    const p = r.put;
                    const chg = (v: number | undefined) => (
                      <span className={v === undefined ? "" : v >= 0 ? "text-emerald-700" : "text-red-600"}>{v === undefined ? "–" : fmt(v)}</span>
                    );
                    return (
                      <tr key={r.strike} className={`border-b border-line/70 ${atm ? "outline outline-1 outline-brand-blue" : ""}`}>
                        <td className={`px-2 py-1.5 text-right ${callItm ? "bg-amber-50/60" : ""}`}><OiCell oi={c?.oi ?? 0} max={maxOi.call} side="call" /></td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{chg(c?.changePct)}</td>
                        {greeks && <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{fmt(c?.vega)}</td>}
                        {greeks && <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{fmt(c?.theta)}</td>}
                        {greeks && <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{fmt(c?.gamma, 4)}</td>}
                        <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{fmt(c?.iv)}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums ${callItm ? "bg-amber-50/60" : ""}`}>{fmt(c?.delta)}</td>
                        <td className={`px-2 py-1.5 text-right ${callItm ? "bg-amber-50/60" : ""}`}>{legButton(c)}</td>
                        <td className={`px-3 py-1.5 text-center font-semibold tabular-nums ${atm ? "bg-brand-blue text-white" : "bg-slate-50 text-ink"}`}>{formatNumber(r.strike, r.strike % 1 ? 2 : 0)}</td>
                        <td className={`px-2 py-1.5 ${putItm ? "bg-amber-50/60" : ""}`}>{legButton(p)}</td>
                        <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{fmt(p?.delta)}</td>
                        <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{fmt(p?.iv)}</td>
                        {greeks && <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{fmt(p?.gamma, 4)}</td>}
                        {greeks && <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{fmt(p?.theta)}</td>}
                        {greeks && <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{fmt(p?.vega)}</td>}
                        <td className={`px-2 py-1.5 tabular-nums ${putItm ? "bg-amber-50/60" : ""}`}>{chg(p?.changePct)}</td>
                        <td className={`px-2 py-1.5 ${putItm ? "bg-amber-50/60" : ""}`}><OiCell oi={p?.oi ?? 0} max={maxOi.put} side="put" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-3 text-xs text-muted sm:px-6">Shaded cells are in the money. The outlined row is the strike nearest the spot price.</p>
          </Card>
        </>
      )}

      {pick && <AddToBasket leg={pick.leg} accounts={accounts} baskets={baskets} onClose={() => setPick(null)} />}
    </div>
  );
}

function AddToBasket({ leg, accounts, baskets, onClose }: { leg: ChainLeg; accounts: ToolAccount[]; baskets: { id: string; name: string }[]; onClose: () => void }) {
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [lots, setLots] = useState("1");
  const [price, setPrice] = useState(leg.ltp ? String(leg.ltp) : "");
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [basket, setBasket] = useState(baskets[0]?.id ?? "");
  const [message, setMessage] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  return (
    <Card
      title={`Add ${leg.symbol} to a basket`}
      description={`Bid ${fmt(leg.bid)} · Ask ${fmt(leg.ask)} · lot ${leg.lotSize}`}
      action={<Button size="sm" variant="ghost" type="button" onClick={onClose}>Close</Button>}
    >
      {baskets.length === 0 ? (
        <p className="text-sm text-muted">Create a basket on the Baskets screen first.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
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
            <label className={labelCls} htmlFor="ab-lots">Lots</label>
            <input id="ab-lots" className={fieldCls} inputMode="numeric" value={lots} onChange={(e) => setLots(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ab-price">Limit price</label>
            <input id="ab-price" className={fieldCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="ab-account">Account</label>
            <select id="ab-account" className={fieldCls} value={account} onChange={(e) => setAccount(e.target.value)}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="ab-basket">Basket</label>
            <select id="ab-basket" className={fieldCls} value={basket} onChange={(e) => setBasket(e.target.value)}>
              {baskets.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              className="w-full"
              disabled={pending}
              onClick={() =>
                start(async () =>
                  setMessage(
                    await addBasketLeg({
                      basketId: basket,
                      brokerAccountId: account,
                      exchange: leg.exchange,
                      token: leg.token,
                      side,
                      productType: "CARRYFORWARD",
                      quantity: Number(lots) * leg.lotSize,
                      limitPrice: Number(price),
                    }),
                  ),
                )
              }
            >
              {pending ? "Adding..." : "Add to basket"}
            </Button>
          </div>
        </div>
      )}
      {message.ok && <p className="mt-3 text-sm text-emerald-700"><Badge tone="success">Added</Badge> {message.ok}</p>}
      {message.error && <p role="alert" className="mt-3 text-sm text-red-600">{message.error}</p>}
    </Card>
  );
}
