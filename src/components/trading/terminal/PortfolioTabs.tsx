"use client";

import { useState } from "react";

import { Badge } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { PRODUCT_LABELS, type DbOrderStatus } from "@/lib/trading/angelRules";
import type { HoldingView, PositionView } from "@/server/data/market";
import type { InstrumentOption, TradeOrderRow } from "@/server/data/trading";
import { pct, price, rupees, signed, tone } from "./format";
import { OrderActions } from "./OrderActions";

export const ORDER_STATUS: Record<DbOrderStatus, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "brand" }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  PENDING_APPROVAL: { label: "Awaiting approval", tone: "warning" },
  QUEUED: { label: "Queued", tone: "info" },
  SUBMITTING: { label: "Sending", tone: "info" },
  PLACED: { label: "Open at Angel", tone: "brand" },
  PARTIALLY_FILLED: { label: "Part filled", tone: "brand" },
  EXECUTED: { label: "Executed", tone: "success" },
  REJECTED: { label: "Rejected", tone: "danger" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

const OPEN: DbOrderStatus[] = ["PENDING_APPROVAL", "QUEUED", "SUBMITTING", "PLACED", "PARTIALLY_FILLED"];

type Tab = "holdings" | "positions" | "open" | "history";

interface Props {
  holdings: HoldingView[];
  positions: PositionView[];
  orders: TradeOrderRow[];
  userId: string;
  onTrade: (instrument: InstrumentOption, side: "BUY" | "SELL", price: number, quantity?: number) => void;
  onSelect: (instrument: InstrumentOption) => void;
}

const th = "px-4 py-3 text-[12px] font-medium text-muted";
const td = "px-4 py-3 tabular-nums";

function Summary({ holdings }: { holdings: HoldingView[] }) {
  const invested = holdings.reduce((s, h) => s + h.invested, 0);
  const current = holdings.reduce((s, h) => s + h.current, 0);
  const day = holdings.reduce((s, h) => s + h.dayPnl, 0);
  const overall = current - invested;
  const tiles = [
    { label: "Invested", value: rupees(invested), sub: "" },
    { label: "Current value", value: rupees(current), sub: "" },
    { label: "Overall gain", value: rupees(overall), sub: invested ? pct((overall / invested) * 100) : "", tone: tone(overall) },
    { label: "Today's gain", value: rupees(day), sub: current - day ? pct((day / (current - day)) * 100) : "", tone: tone(day) },
  ];
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden border-b border-line bg-line lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="bg-card px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-muted">{t.label}</div>
          <div className={`mt-1 text-base font-semibold tabular-nums sm:text-lg ${t.tone ?? "text-ink"}`}>
            {t.value} {t.sub && <span className="text-xs font-medium">{t.sub}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

function TradeButtons({ instrument, onTrade, ltp, qty }: { instrument: InstrumentOption | null; onTrade: Props["onTrade"]; ltp: number; qty?: number }) {
  if (!instrument) return null;
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={() => onTrade(instrument, "BUY", ltp)} className="h-7 rounded-md bg-emerald-500 px-2.5 text-xs font-semibold text-white hover:bg-emerald-600">Buy</button>
      <button type="button" onClick={() => onTrade(instrument, "SELL", ltp, qty)} className="h-7 rounded-md bg-red-500 px-2.5 text-xs font-semibold text-white hover:bg-red-600">Sell</button>
    </div>
  );
}

interface PhoneRow {
  key: string;
  title: string;
  sub: string;
  value: string;
  change: string;
  tone: string;
  onClick?: () => void;
}

/** Phone rows: name and detail on the left, value and gain on the right. */
function PhoneList({ rows, empty }: { rows: PhoneRow[]; empty: string }) {
  return (
    <ul className="divide-y divide-line md:hidden">
      {rows.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">{empty}</li>}
      {rows.map((r) => (
        <li key={r.key}>
          <button type="button" onClick={r.onClick} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left active:bg-raised">
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold text-ink">{r.title}</div>
              <div className="truncate text-xs text-muted">{r.sub}</div>
            </div>
            <div className="shrink-0 text-right tabular-nums">
              <div className="text-[15px] font-semibold text-ink">{r.value}</div>
              <div className={`text-xs font-medium ${r.tone}`}>{r.change}</div>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Holdings, positions and orders under the chart, all live. */
export function PortfolioTabs({ holdings, positions, orders, userId, onTrade, onSelect }: Props) {
  const open = orders.filter((o) => OPEN.includes(o.status));
  const history = orders.filter((o) => !OPEN.includes(o.status));
  const [tab, setTab] = useState<Tab>("holdings");
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "holdings", label: "Holdings", count: holdings.length },
    { key: "positions", label: "Positions", count: positions.length },
    { key: "open", label: "Open orders", count: open.length },
    { key: "history", label: "Order history", count: history.length },
  ];

  return (
    <div className="overflow-hidden rounded-xl2 bg-card shadow-card">
      <div className="flex gap-1 overflow-x-auto border-b border-line px-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${tab === t.key ? "border-brand-blue text-brand-blue" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label} <span className="ml-1 rounded-md bg-raised px-1.5 py-0.5 text-xs text-muted">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "holdings" && (
        <>
          <Summary holdings={holdings} />
          <PhoneList
            empty="No holdings synced from Angel yet."
            rows={holdings.map((h) => ({
              key: h.key,
              title: h.symbol,
              sub: `${h.account} · ${h.quantity.toLocaleString("en-IN")} @ ${price(h.avgPrice)}`,
              value: price(h.current),
              change: `${signed(h.pnl)} (${pct(h.pnlPct)})`,
              tone: tone(h.pnl),
              onClick: h.instrument ? () => onSelect(h.instrument!) : undefined,
            }))}
          />
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-raised text-left">
                <tr>
                  <th className={th}>Name</th>
                  <th className={`${th} text-right`}>Qty</th>
                  <th className={`${th} text-right`}>Avg price</th>
                  <th className={`${th} text-right`}>LTP</th>
                  <th className={`${th} text-right`}>Invested</th>
                  <th className={`${th} text-right`}>Current value</th>
                  <th className={`${th} text-right`}>Overall G/L</th>
                  <th className={`${th} text-right`}>Day&apos;s G/L</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {holdings.length === 0 && (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-muted">No holdings synced from Angel yet.</td></tr>
                )}
                {holdings.map((h) => (
                  <tr key={h.key} className="hover:bg-raised">
                    <td className="px-4 py-3">
                      <button type="button" className="text-left" onClick={() => h.instrument && onSelect(h.instrument)}>
                        <div className="font-semibold text-ink">{h.symbol}</div>
                        <div className="text-xs text-muted">{h.account}</div>
                      </button>
                    </td>
                    <td className={`${td} text-right`}>{h.quantity.toLocaleString("en-IN")}</td>
                    <td className={`${td} text-right`}>{price(h.avgPrice)}</td>
                    <td className={`${td} text-right font-medium text-ink`}>{price(h.ltp)}</td>
                    <td className={`${td} text-right`}>{price(h.invested)}</td>
                    <td className={`${td} text-right`}>{price(h.current)}</td>
                    <td className={`${td} text-right ${tone(h.pnl)}`}>{signed(h.pnl)}<div className="text-xs">{pct(h.pnlPct)}</div></td>
                    <td className={`${td} text-right ${tone(h.dayPnl)}`}>{signed(h.dayPnl)}<div className="text-xs">{pct(h.dayPct)}</div></td>
                    <td className="px-4 py-3"><TradeButtons instrument={h.instrument} onTrade={onTrade} ltp={h.ltp} qty={h.quantity} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "positions" && (
        <>
        <PhoneList
          empty="No positions today."
          rows={positions.map((p) => ({
            key: p.key,
            title: p.symbol,
            sub: `${p.account} · ${PRODUCT_LABELS[p.productType] ?? p.productType} · ${p.netQty.toLocaleString("en-IN")} @ ${price(p.avgPrice)}`,
            value: price(p.ltp),
            change: signed(p.pnl),
            tone: tone(p.pnl),
            onClick: p.instrument ? () => onSelect(p.instrument!) : undefined,
          }))}
        />
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-raised text-left">
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Product</th>
                <th className={`${th} text-right`}>Net qty</th>
                <th className={`${th} text-right`}>Avg price</th>
                <th className={`${th} text-right`}>LTP</th>
                <th className={`${th} text-right`}>P&amp;L</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {positions.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-muted">No positions today.</td></tr>
              )}
              {positions.map((p) => (
                <tr key={p.key} className="hover:bg-raised">
                  <td className="px-4 py-3"><div className="font-semibold text-ink">{p.symbol}</div><div className="text-xs text-muted">{p.account} · {p.exchange}</div></td>
                  <td className="px-4 py-3 text-muted">{PRODUCT_LABELS[p.productType] ?? p.productType}</td>
                  <td className={`${td} text-right`}>{p.netQty.toLocaleString("en-IN")}</td>
                  <td className={`${td} text-right`}>{price(p.avgPrice)}</td>
                  <td className={`${td} text-right font-medium text-ink`}>{price(p.ltp)}</td>
                  <td className={`${td} text-right ${tone(p.pnl)}`}>{signed(p.pnl)}</td>
                  <td className="px-4 py-3"><TradeButtons instrument={p.instrument} onTrade={onTrade} ltp={p.ltp} qty={Math.abs(p.netQty)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {(tab === "open" || tab === "history") && (
        <>
        <ul className="divide-y divide-line md:hidden">
          {(tab === "open" ? open : history).length === 0 && (
            <li className="px-4 py-10 text-center text-sm text-muted">{tab === "open" ? "No open orders." : "No orders in the last 7 days."}</li>
          )}
          {(tab === "open" ? open : history).map((o) => (
            <li key={o.id} className="space-y-2 px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[15px]">
                    <span className={o.side === "BUY" ? "font-semibold text-up" : "font-semibold text-down"}>{o.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
                    <span className="font-semibold text-ink">{o.symbol}</span>
                  </div>
                  <div className="text-xs text-muted">{o.account} · {o.quantity.toLocaleString("en-IN")}{o.filledQuantity ? ` (${o.filledQuantity.toLocaleString("en-IN")} filled)` : ""} @ {price(o.limitPrice)}</div>
                </div>
                <Badge tone={ORDER_STATUS[o.status].tone} dot>{ORDER_STATUS[o.status].label}</Badge>
              </div>
              {o.reason && <div className="text-xs text-muted">{o.reason}</div>}
              <OrderActions row={o} userId={userId} />
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-sm">
            <thead className="bg-raised text-left">
              <tr>
                <th className={th}>Time</th>
                <th className={th}>Order</th>
                <th className={`${th} text-right`}>Qty (filled)</th>
                <th className={`${th} text-right`}>Limit / avg</th>
                <th className={th}>Status</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(tab === "open" ? open : history).length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-muted">{tab === "open" ? "No open orders." : "No orders in the last 7 days."}</td></tr>
              )}
              {(tab === "open" ? open : history).map((o) => (
                <tr key={o.id} className="align-top hover:bg-raised">
                  <td className="px-4 py-3 text-muted">{formatDateTime(o.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className={o.side === "BUY" ? "font-semibold text-up" : "font-semibold text-down"}>{o.side === "BUY" ? "Buy" : "Sell"}</span>{" "}
                    <span className="font-semibold text-ink">{o.symbol}</span>
                    <div className="text-xs text-muted">{o.account} · {PRODUCT_LABELS[o.productType] ?? o.productType}{o.createdByName ? ` · by ${o.createdByName}` : ""}</div>
                  </td>
                  <td className={`${td} text-right`}>{o.quantity.toLocaleString("en-IN")}{o.filledQuantity ? ` (${o.filledQuantity.toLocaleString("en-IN")})` : ""}</td>
                  <td className={`${td} text-right`}>{price(o.limitPrice)}{o.averagePrice ? ` / ${price(o.averagePrice)}` : ""}</td>
                  <td className="max-w-sm px-4 py-3">
                    <Badge tone={ORDER_STATUS[o.status].tone} dot>{ORDER_STATUS[o.status].label}</Badge>
                    {o.reason && <div className="mt-1 text-xs text-muted">{o.reason}</div>}
                  </td>
                  <td className="px-4 py-3"><OrderActions row={o} userId={userId} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
