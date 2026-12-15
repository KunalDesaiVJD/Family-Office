"use client";

import { useActionState, type ReactNode } from "react";

import { createAlert, type AlertFormState } from "@/app/(app)/broker-hub/alerts/actions";
import type { ResearchData, StockWindowData } from "@/app/(app)/broker-hub/stock/windowActions";
import { GttForm } from "@/components/tools/GttForm";
import { OrderTicket } from "@/components/trading/OrderTicket";
import { MarketDepthPanel } from "@/components/trading/terminal/MarketDepthPanel";
import { price } from "@/components/trading/terminal/format";
import { Button, fieldClass, labelClass } from "@/components/ui";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import type { TlObject, TlValue } from "@/lib/research/trendlyneText";
import type { QuoteView } from "@/server/data/market";

export type PanelState =
  | { kind: "order"; side: "BUY" | "SELL"; price?: number; quantity?: number }
  | { kind: "gtt"; target?: number; stop?: number }
  | { kind: "depth" }
  | { kind: "alert" }
  | { kind: "breakup" }
  | { kind: "dividends" }
  | { kind: "tax" };

const TITLES: Record<PanelState["kind"], string> = {
  order: "Order",
  gtt: "Set stop-loss / target (GTT)",
  depth: "Market depth",
  alert: "Add price alert",
  breakup: "Quantity breakup",
  dividends: "Dividends earned",
  tax: "Tax if sold today",
};

// Equity capital-gains rates from 23 Jul 2024 (sections 111A and 112A).
const STCG_RATE = 0.2;
const LTCG_RATE = 0.125;

/** The right-hand panel (full screen on a phone) for one action on this stock. */
export function ActionPanel({
  panel,
  data,
  quote,
  research,
  onChange,
  onClose,
  onDone,
}: {
  panel: PanelState;
  data: StockWindowData;
  quote: QuoteView | null;
  research: ResearchData | null;
  onChange: (p: PanelState) => void;
  onClose: () => void;
  onDone: () => void;
}) {
  const inst = data.instrument;
  let body: ReactNode;
  switch (panel.kind) {
    case "order":
      body = !inst ? (
        <Muted>This symbol cannot be traded here.</Muted>
      ) : data.accounts.length === 0 ? (
        <Muted>No Angel account is linked on the office PC yet.</Muted>
      ) : (
        <>
          {!data.liveTrading && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">Live trading is switched off, so orders wait until it is on.</p>}
          <OrderTicket
            key={`${panel.side}-${panel.price}-${panel.quantity}`}
            accounts={data.accounts}
            preset={{ instrument: inst, side: panel.side, price: panel.price, quantity: panel.quantity }}
            compact
            quote={quote}
          />
        </>
      );
      break;
    case "gtt":
      body = !inst ? (
        <Muted>GTT needs an NSE or BSE share.</Muted>
      ) : (
        <GttForm
          key={`${panel.target}-${panel.stop}`}
          accounts={data.gttAccounts}
          preset={{
            instrument: inst,
            side: "SELL",
            kind: panel.target && panel.stop ? "OCO" : panel.target || panel.stop ? "SINGLE" : "OCO",
            target: panel.target,
            stop: panel.stop,
            accountId: data.family?.accounts.find((a) => (a.angelQty ?? a.booksQty) > 0)?.brokerAccountId,
            quantity: data.family?.accounts.find((a) => (a.angelQty ?? a.booksQty) > 0)?.angelQty ?? undefined,
          }}
        />
      );
      break;
    case "depth":
      body = quote ? <MarketDepthPanel quote={quote} /> : <Muted>Waiting for the Angel quote…</Muted>;
      break;
    case "alert":
      body = inst ? <AlertForm exchange={inst.exchange} token={inst.token} ltp={quote?.ltp ?? null} onDone={onDone} /> : <Muted>Alerts need a listed symbol.</Muted>;
      break;
    case "breakup":
      body = <Breakup data={data} />;
      break;
    case "dividends":
      body = <Dividends data={data} research={research} />;
      break;
    case "tax":
      body = <TaxIfSold data={data} ltp={quote?.ltp ?? null} onSell={() => onChange({ kind: "order", side: "SELL", price: quote?.ltp ?? undefined })} />;
      break;
  }
  return (
    <aside className="absolute inset-0 z-30 flex flex-col bg-card md:static md:w-[380px] md:shrink-0 md:border-l md:border-line">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h3 className="text-[14px] font-semibold text-ink">{panel.kind === "order" ? (panel.side === "BUY" ? "Buy" : "Sell") : TITLES[panel.kind]}</h3>
        <button type="button" onClick={onClose} aria-label="Close panel" className="grid h-8 w-8 place-items-center rounded-full text-[16px] text-muted hover:bg-raised hover:text-ink">
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{body}</div>
    </aside>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

function AlertForm({ exchange, token, ltp, onDone }: { exchange: string; token: string; ltp: number | null; onDone: () => void }) {
  const [state, action, pending] = useActionState<AlertFormState, FormData>(async (prev, form) => {
    const r = await createAlert(prev, form);
    if (r.ok) onDone();
    return r;
  }, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="exchange" value={exchange} />
      <input type="hidden" name="token" value={token} />
      <div>
        <label className={labelClass} htmlFor="sw-alert-cond">Alert me when the price is</label>
        <select id="sw-alert-cond" name="condition" className={fieldClass} defaultValue="ABOVE">
          <option value="ABOVE">At or above</option>
          <option value="BELOW">At or below</option>
        </select>
      </div>
      <div>
        <label className={labelClass} htmlFor="sw-alert-price">Price</label>
        <input id="sw-alert-price" name="price" inputMode="decimal" defaultValue={ltp ? ltp.toFixed(2) : ""} className={fieldClass} />
      </div>
      <div>
        <label className={labelClass} htmlFor="sw-alert-note">Note (optional)</label>
        <input id="sw-alert-note" name="note" maxLength={120} className={fieldClass} />
      </div>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Add alert"}</Button>
      {state.error && <p role="alert" className="text-sm text-down">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-up">{state.ok}</p>}
    </form>
  );
}

const DAY = 86_400_000;

function Breakup({ data }: { data: StockWindowData }) {
  const fam = data.family;
  if (!fam) return <Muted>No family holding.</Muted>;
  const openSell = new Map<string, number>();
  for (const o of data.orders) {
    if (o.side === "SELL" && ["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"].includes(o.status)) {
      openSell.set(o.account, (openSell.get(o.account) ?? 0) + o.quantity - o.filled);
    }
  }
  const rows = fam.accounts.filter((a) => (a.angelQty ?? 0) > 0 || a.booksQty > 0);
  if (!rows.length) return <Muted>No family account holds {data.base} today.</Muted>;
  return (
    <div className="space-y-3">
      {rows.map((a) => {
        const lots = fam.lots.filter((l) => l.brokerAccountId === a.brokerAccountId);
        const longQ = lots.filter((l) => l.holdingDays > 365).reduce((s, l) => s + l.quantity, 0);
        const shortQ = lots.reduce((s, l) => s + l.quantity, 0) - longQ;
        const blocked = openSell.get(a.account) ?? 0;
        const total = a.angelQty ?? a.booksQty;
        return (
          <div key={a.brokerAccountId} className="rounded-xl bg-raised p-3 text-[13px]">
            <div className="mb-2 font-semibold text-ink">{a.account}</div>
            <dl className="grid grid-cols-2 gap-y-1.5">
              <dt className="text-muted">Angel holding</dt>
              <dd className="text-right tabular-nums">{a.angelQty === null ? "–" : formatNumber(a.angelQty)}</dd>
              <dt className="text-muted">Our books (FIFO)</dt>
              <dd className="text-right tabular-nums">{formatNumber(a.booksQty)}</dd>
              <dt className="text-muted">Long term (over 1 year)</dt>
              <dd className="text-right tabular-nums text-up">{formatNumber(longQ)}</dd>
              <dt className="text-muted">Short term</dt>
              <dd className="text-right tabular-nums">{formatNumber(shortQ)}</dd>
              <dt className="text-muted">In open sell orders</dt>
              <dd className="text-right tabular-nums">{formatNumber(blocked)}</dd>
              <dt className="text-muted">Free to sell</dt>
              <dd className="text-right font-semibold tabular-nums">{formatNumber(Math.max(0, total - blocked))}</dd>
            </dl>
            {lots.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[12.5px] text-brand-blue">{lots.length} buy lots</summary>
                <ul className="mt-1.5 space-y-1 text-[12px]">
                  {lots.map((l) => (
                    <li key={l.id} className="flex justify-between gap-2">
                      <span>{formatDate(l.buyDate)} · {formatNumber(l.quantity)} @ {price(l.price)}</span>
                      <span className={l.holdingDays > 365 ? "text-up" : "text-muted"}>{l.holdingDays > 365 ? "long term" : `long term in ${365 - l.holdingDays + 1} days`}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {a.angelQty !== null && a.angelQty !== a.booksQty && (
              <p className="mt-2 text-[12px] text-amber-600">Angel and our books differ by {formatNumber(Math.abs(a.angelQty - a.booksQty))}. Check the Reconciliation Centre.</p>
            )}
          </div>
        );
      })}
    </div>
  );
}

const arr = (v: TlValue | undefined): TlObject[] => (Array.isArray(v) ? (v as TlObject[]) : []);

function Dividends({ data, research }: { data: StockWindowData; research: ResearchData | null }) {
  const fam = data.family;
  const table = arr((research?.events?.dividend as TlObject | undefined)?.tableData);
  if (!research?.events) return <Muted>Fetching dividend history from Trendlyne…</Muted>;
  if (!table.length) return <Muted>Trendlyne shows no dividends for {data.base}.</Muted>;
  if (!fam || !fam.lots.length) return <Muted>No shares on record to match dividends against.</Muted>;
  let total = 0;
  const rows = table
    .map((d) => {
      const ex = Date.parse(String(d.exdate ?? ""));
      const amount = Number(d.amount ?? 0);
      if (!Number.isFinite(ex) || !amount) return null;
      const byAccount = new Map<string, number>();
      for (const l of fam.lots) if (Date.parse(l.buyDate) < ex) byAccount.set(l.account, (byAccount.get(l.account) ?? 0) + l.quantity);
      const qty = [...byAccount.values()].reduce((s, q) => s + q, 0);
      if (!qty) return null;
      total += qty * amount;
      return { ex: String(d.exdate), amount, qty, byAccount };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (!rows.length) return <Muted>None of the shares held now were held on a dividend ex-date.</Muted>;
  return (
    <div className="space-y-3 text-[13px]">
      <div className="rounded-xl bg-raised p-3">
        <div className="text-muted">Estimated dividends on shares held today</div>
        <div className="text-[20px] font-semibold text-up">{formatINR(total)}</div>
        <p className="mt-1 text-[12px] text-muted">From the Trendlyne dividend list and the buy dates of the lots still held. Shares sold earlier are not counted; the ledger shows the actual credits.</p>
      </div>
      {rows.map((r) => (
        <div key={r.ex} className="rounded-lg border border-line p-2.5">
          <div className="flex justify-between font-medium">
            <span>Ex-date {formatDate(r.ex)}</span>
            <span>{formatINR(r.qty * r.amount)}</span>
          </div>
          <div className="text-[12px] text-muted">
            ₹{r.amount} a share × {formatNumber(r.qty)} ·{" "}
            {[...r.byAccount.entries()].map(([a, q]) => `${a.split(" · ")[0]} ${formatNumber(q)}`).join(", ")}
          </div>
        </div>
      ))}
    </div>
  );
}

function TaxIfSold({ data, ltp, onSell }: { data: StockWindowData; ltp: number | null; onSell: () => void }) {
  const fam = data.family;
  if (!fam || !fam.lots.length) return <Muted>No open lots on record for {data.base}.</Muted>;
  if (!ltp) return <Muted>Waiting for the live price…</Muted>;
  const by = new Map<string, { lt: number; st: number; ltQty: number; stQty: number }>();
  for (const l of fam.lots) {
    const r = by.get(l.account) ?? { lt: 0, st: 0, ltQty: 0, stQty: 0 };
    const gain = (ltp - l.price) * l.quantity;
    if (l.holdingDays > 365) {
      r.lt += gain;
      r.ltQty += l.quantity;
    } else {
      r.st += gain;
      r.stQty += l.quantity;
    }
    by.set(l.account, r);
  }
  const tax = (r: { lt: number; st: number }) => Math.max(0, r.st) * STCG_RATE + Math.max(0, r.lt) * LTCG_RATE;
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-[12px] text-muted">
        At {price(ltp)} against the cost of each lot. Short-term gains at 20%, long-term at 12.5% before the ₹1,25,000 yearly exemption, which is shared across all sales by the same member. Losses shown can offset other gains. Cess and surcharge are not included.
      </p>
      {[...by.entries()].map(([account, r]) => (
        <div key={account} className="rounded-xl bg-raised p-3">
          <div className="mb-1.5 font-semibold text-ink">{account}</div>
          <dl className="grid grid-cols-2 gap-y-1">
            <dt className="text-muted">Long-term gain ({formatNumber(r.ltQty)} shares)</dt>
            <dd className={`text-right tabular-nums ${r.lt >= 0 ? "text-up" : "text-down"}`}>{formatINR(r.lt)}</dd>
            <dt className="text-muted">Short-term gain ({formatNumber(r.stQty)} shares)</dt>
            <dd className={`text-right tabular-nums ${r.st >= 0 ? "text-up" : "text-down"}`}>{formatINR(r.st)}</dd>
            <dt className="text-muted">Estimated tax</dt>
            <dd className="text-right font-semibold tabular-nums">{formatINR(tax(r))}</dd>
          </dl>
        </div>
      ))}
      <Button variant="outline" onClick={onSell}>Sell</Button>
    </div>
  );
}
