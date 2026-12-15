"use client";

import { read } from "@/lib/read/readClient";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button, Card } from "@/components/ui";
import { placeMultiAccountOrder, type MultiOrderResult } from "@/app/(app)/broker-hub/stock/actions";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { useLive } from "@/lib/live/LiveProvider";
import { splitQuantity, type QuantityMode } from "@/lib/portfolio/stockView";
import type { QuoteView } from "@/server/data/market";
import type { HeldStock, StockAccountRow } from "@/server/data/stockView";
import type { InstrumentOption } from "@/server/data/trading";
import { STOCK_TRADE_EVENT } from "@/components/stock/StockMarketPanel";
import { InstrumentPicker, fieldCls, labelCls } from "./InstrumentPicker";

const signed = (n: number) => `${n >= 0 ? "+" : "-"}${formatINR(Math.abs(n))}`;
const tone = (n: number) => (n >= 0 ? "text-emerald-700" : "text-red-600");

/** Choose a stock: one the family holds, or any NSE/BSE share. */
export function StockPicker({ held, current }: { held: HeldStock[]; current: string }) {
  const router = useRouter();
  const [search, setSearch] = useState<InstrumentOption | null>(null);
  const go = (base: string) => base && router.push(`?s=${encodeURIComponent(base)}`);
  useEffect(() => {
    if (search) go(search.name || search.symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className={labelCls} htmlFor="sv-held">Stocks the family holds</label>
        <select id="sv-held" className={fieldCls} value={held.some((h) => h.base === current) ? current : ""} onChange={(e) => go(e.target.value)}>
          <option value="">Choose a stock…</option>
          {held.map((h) => (
            <option key={h.base} value={h.base}>{h.base} · {formatNumber(h.quantity)} shares</option>
          ))}
        </select>
      </div>
      <div>
        <span className={labelCls}>Or search any share</span>
        <InstrumentPicker value={search} onChange={setSearch} exchanges={["NSE", "BSE"]} placeholder="e.g. HDFCBANK" />
      </div>
    </div>
  );
}

interface Props {
  instrument: InstrumentOption;
  accounts: StockAccountRow[];
  totals: { angelQty: number; booksQty: number; invested: number; avgCost: number; realised: number };
}

/** Live price, holdings per account with tick boxes, and one order to every ticked account. */
export function StockAccountsAndOrder({ instrument, accounts, totals }: Props) {
  const [quote, setQuote] = useState<QuoteView | null>(null);
  const refresh = useCallback(() => {
    read("stockQuote", instrument.exchange, instrument.token, instrument.symbol, instrument.name).then(setQuote).catch(() => undefined);
  }, [instrument]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);
  useLive(["quotes"], refresh);

  const ltp = quote?.ltp ?? null;
  const heldBy = (a: StockAccountRow) => a.angelQty ?? a.booksQty;

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [side, setSide] = useState<"BUY" | "SELL">("SELL");
  const [mode, setMode] = useState<QuantityMode>("HOLDING");
  const [same, setSame] = useState("");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [price, setPrice] = useState("");
  const [product, setProduct] = useState("DELIVERY");
  const [result, setResult] = useState<MultiOrderResult>({});
  const [pending, start] = useTransition();

  useEffect(() => {
    if (side === "BUY" && mode === "HOLDING") setMode("SAME");
  }, [side, mode]);
  // Buy / Sell at the top of the Stock page open this card on that side.
  useEffect(() => {
    const onTrade = (e: Event) => {
      const s = (e as CustomEvent<{ side: "BUY" | "SELL" }>).detail?.side;
      if (s !== "BUY" && s !== "SELL") return;
      setSide(s);
      if (s === "SELL" && selected.size === 0) setSelected(new Set(tradable.filter((a) => heldBy(a) > 0).map((a) => a.brokerAccountId)));
      document.getElementById("stock-order")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(STOCK_TRADE_EVENT, onTrade);
    return () => window.removeEventListener(STOCK_TRADE_EVENT, onTrade);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, accounts]);
  useEffect(() => {
    if (!price && ltp) setPrice(String(ltp));
  }, [ltp, price]);

  const tradable = accounts.filter((a) => a.canTrade);
  const legs = useMemo(
    () =>
      splitQuantity(
        tradable.filter((a) => selected.has(a.brokerAccountId)).map((a) => ({ brokerAccountId: a.brokerAccountId, held: heldBy(a) })),
        mode,
        side,
        Number(same),
        Object.fromEntries(Object.entries(custom).map(([k, v]) => [k, Number(v)])),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tradable, selected, mode, side, same, custom],
  );
  const totalQty = legs.reduce((s, l) => s + l.quantity, 0);
  const oversell = side === "SELL" ? legs.filter((l) => l.quantity > heldBy(accounts.find((a) => a.brokerAccountId === l.brokerAccountId)!)) : [];

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allTicked = tradable.length > 0 && tradable.every((a) => selected.has(a.brokerAccountId));
  const tickAll = () => setSelected(allTicked ? new Set() : new Set(tradable.filter((a) => side === "BUY" || heldBy(a) > 0).map((a) => a.brokerAccountId)));

  const value = ltp !== null ? totals.booksQty * ltp : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          ["Live price", ltp === null ? "Waiting for price" : formatNumber(ltp, 2), quote && ltp !== null ? `${quote.changePct >= 0 ? "+" : ""}${formatNumber(quote.changePct, 2)}% today` : instrument.exchange],
          ["Shares at Angel", formatNumber(totals.angelQty), "latest holdings sync"],
          ["Shares in our books", formatNumber(totals.booksQty), totals.booksQty !== totals.angelQty ? "differs from Angel" : "matches Angel"],
          ["Average cost", totals.avgCost ? formatNumber(totals.avgCost, 2) : "–", "FIFO, incl. charges"],
          ["Invested", formatINR(totals.invested), value !== null ? `now ${formatINR(value)}` : ""],
          ["Unrealised P&L", value !== null ? signed(value - totals.invested) : "–", `realised ${signed(totals.realised)}`],
        ].map(([k, v, sub]) => (
          <div key={k} className="rounded-xl border border-line bg-white px-4 py-3 shadow-card">
            <div className="text-xs text-muted">{k}</div>
            <div className={`mt-1 text-base font-semibold tabular-nums ${k === "Unrealised P&L" && value !== null ? tone(value - totals.invested) : "text-ink"}`}>{v}</div>
            {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
          </div>
        ))}
      </div>

      <Card padded={false} title="Holdings by account" description="Tick the accounts to trade. Angel's quantity is what is in the demat; our books come from contract notes, trade reports and portal fills.">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <th className="px-3 py-2 text-left"><input type="checkbox" aria-label="Tick every account" checked={allTicked} onChange={tickAll} /></th>
                <th className="px-3 py-2 text-left">Account</th>
                <th className="px-3 py-2 text-right">At Angel</th>
                <th className="px-3 py-2 text-right">Our books</th>
                <th className="px-3 py-2 text-right">Avg cost</th>
                <th className="px-3 py-2 text-right">Invested</th>
                <th className="px-3 py-2 text-right">P&amp;L</th>
                <th className="px-3 py-2 text-left">First bought</th>
                {mode === "CUSTOM" && <th className="px-3 py-2 text-right">Order qty</th>}
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => {
                const pnl = ltp !== null ? a.booksQty * ltp - a.invested : null;
                return (
                  <tr key={a.brokerAccountId} className={`border-b border-line/70 ${selected.has(a.brokerAccountId) ? "bg-blue-50/50" : ""}`}>
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={`Tick ${a.account}`} disabled={!a.canTrade} checked={selected.has(a.brokerAccountId)} onChange={() => toggle(a.brokerAccountId)} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-ink">{a.account}</div>
                      {!a.canTrade && <div className="text-xs text-muted">No Angel keys on the office PC</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.angelQty === null ? "–" : formatNumber(a.angelQty)}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${a.angelQty !== null && a.angelQty !== a.booksQty ? "text-amber-700" : ""}`}>{formatNumber(a.booksQty)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.booksAvg ? formatNumber(a.booksAvg, 2) : a.angelAvg ? `${formatNumber(a.angelAvg, 2)}*` : "–"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.invested ? formatINR(a.invested) : "–"}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${pnl !== null && a.booksQty ? tone(pnl) : ""}`}>{pnl !== null && a.booksQty ? signed(pnl) : "–"}</td>
                    <td className="px-3 py-2 text-muted">{a.firstBought ? formatDate(a.firstBought) : "–"}</td>
                    {mode === "CUSTOM" && (
                      <td className="px-3 py-2 text-right">
                        <input className={`${fieldCls} h-8 w-24 text-right`} inputMode="numeric" disabled={!selected.has(a.brokerAccountId)} value={custom[a.brokerAccountId] ?? ""} onChange={(e) => setCustom({ ...custom, [a.brokerAccountId]: e.target.value })} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-line md:hidden">
          <li className="flex items-center justify-between px-4 py-2 text-sm">
            <label className="inline-flex items-center gap-2 text-muted"><input type="checkbox" checked={allTicked} onChange={tickAll} /> Tick every account</label>
          </li>
          {accounts.map((a) => (
            <li key={a.brokerAccountId} className={`px-4 py-3 ${selected.has(a.brokerAccountId) ? "bg-blue-50/50" : ""}`}>
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-5 w-5" disabled={!a.canTrade} checked={selected.has(a.brokerAccountId)} onChange={() => toggle(a.brokerAccountId)} />
                <span className="flex-1">
                  <span className="block font-medium text-ink">{a.account}</span>
                  <span className="mt-1 grid grid-cols-3 gap-2 text-xs text-muted">
                    <span>Angel <b className="block text-sm text-ink">{a.angelQty === null ? "–" : formatNumber(a.angelQty)}</b></span>
                    <span>Books <b className="block text-sm text-ink">{formatNumber(a.booksQty)}</b></span>
                    <span>Avg <b className="block text-sm text-ink">{a.booksAvg ? formatNumber(a.booksAvg, 2) : "–"}</b></span>
                  </span>
                </span>
              </label>
              {mode === "CUSTOM" && selected.has(a.brokerAccountId) && (
                <input className={`${fieldCls} mt-2`} inputMode="numeric" placeholder="Quantity" value={custom[a.brokerAccountId] ?? ""} onChange={(e) => setCustom({ ...custom, [a.brokerAccountId]: e.target.value })} />
              )}
            </li>
          ))}
        </ul>
        <p className="px-4 py-2 text-xs text-muted sm:px-6">* Angel&apos;s average, shown where our books have no purchase for that account yet.</p>
      </Card>

      <div id="stock-order" className="scroll-mt-24" />
      <Card title="Trade in every ticked account" description="One limit order per account, sent together. Each one still passes the kill switch, the user's limits and the approval rules.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
            <label className={labelCls} htmlFor="sv-mode">Quantity</label>
            <select id="sv-mode" className={fieldCls} value={mode} onChange={(e) => setMode(e.target.value as QuantityMode)}>
              {side === "SELL" && <option value="HOLDING">Each account&apos;s full holding</option>}
              <option value="SAME">Same quantity in each</option>
              <option value="CUSTOM">Different quantity per account</option>
            </select>
            {mode === "SAME" && <input className={`${fieldCls} mt-2`} inputMode="numeric" placeholder="Shares per account" value={same} onChange={(e) => setSame(e.target.value)} />}
          </div>
          <div>
            <label className={labelCls} htmlFor="sv-price">Limit price</label>
            <div className="flex gap-2">
              <input id="sv-price" className={fieldCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
              <Button type="button" variant="outline" disabled={ltp === null} onClick={() => ltp !== null && setPrice(String(ltp))}>LTP</Button>
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="sv-product">Product</label>
            <select id="sv-product" className={fieldCls} value={product} onChange={(e) => setProduct(e.target.value)}>
              <option value="DELIVERY">Delivery (CNC)</option>
              <option value="INTRADAY">Intraday</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 text-sm">
          <span className="text-muted">
            {legs.length === 0
              ? "Tick one or more accounts."
              : `${side === "BUY" ? "Buy" : "Sell"} ${formatNumber(totalQty)} ${instrument.symbol} across ${legs.length} account${legs.length > 1 ? "s" : ""}${Number(price) > 0 ? `, about ${formatINR(totalQty * Number(price))}` : ""}.`}
          </span>
          <Button
            type="button"
            disabled={pending || legs.length === 0 || !(Number(price) > 0) || oversell.length > 0}
            onClick={() =>
              start(async () => {
                setResult(await placeMultiAccountOrder({ exchange: instrument.exchange, token: instrument.token, side, productType: product, price: Number(price), legs }));
              })
            }
          >
            {pending ? "Sending..." : `${side === "BUY" ? "Buy" : "Sell"} in ${legs.length || ""} account${legs.length === 1 ? "" : "s"}`.replace("  ", " ")}
          </Button>
        </div>
        {oversell.length > 0 && <p className="mt-2 text-sm text-amber-700">The quantity is more than the shares held in {oversell.length} ticked account{oversell.length > 1 ? "s" : ""}.</p>}
        {result.error && <p role="alert" className="mt-2 text-sm text-red-600">{result.error}</p>}
        {result.ok && <p role="status" className="mt-2 text-sm text-emerald-700">{result.ok} Follow them on the Trade screen.</p>}
      </Card>
    </div>
  );
}
