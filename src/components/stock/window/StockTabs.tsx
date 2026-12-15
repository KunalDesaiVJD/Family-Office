"use client";

import type { ReactNode } from "react";

import type { ResearchData, StockWindowData } from "@/app/(app)/broker-hub/stock/windowActions";
import { pct, price } from "@/components/trading/terminal/format";
import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { performance } from "@/lib/market/indicators";
import type { Candle } from "@/lib/market/marketData";
import type { TlObject, TlValue } from "@/lib/research/trendlyneText";
import { ORDER_STATUS } from "@/lib/trading/orderStatus";
import type { DbOrderStatus } from "@/lib/trading/angelRules";
import type { QuoteView } from "@/server/data/market";
import type { PanelState } from "./StockPanels";

// ---------- small building blocks ----------

export function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="border-b border-line px-4 py-4 last:border-0 sm:px-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-[14px] font-semibold text-ink">{title}</h3>
        {note && <span className="text-[11.5px] text-muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Stats({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11.5px] text-muted">{k}</dt>
          <dd className="truncate text-[14px] font-semibold tabular-nums text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A low-high band with a marker for where today's price sits. */
function Band({ low, high, at, lowLabel, highLabel }: { low: number; high: number; at: number | null; lowLabel: string; highLabel: string }) {
  const pos = at !== null && high > low ? Math.min(100, Math.max(0, ((at - low) / (high - low)) * 100)) : null;
  return (
    <div>
      <div className="relative mt-3 h-1.5 rounded-full bg-gradient-to-r from-red-500 via-slate-400 to-emerald-500">
        {pos !== null && <span className="absolute -top-2.5 -ml-1.5 text-[10px] text-ink" style={{ left: `${pos}%` }}>▼</span>}
      </div>
      <div className="mt-1.5 flex justify-between text-[12px] tabular-nums">
        <span>
          <b className="text-ink">{price(low)}</b> <span className="text-muted">{lowLabel}</span>
        </span>
        <span>
          <span className="text-muted">{highLabel}</span> <b className="text-ink">{price(high)}</b>
        </span>
      </div>
    </div>
  );
}

const obj = (v: TlValue | undefined): TlObject => (v && typeof v === "object" && !Array.isArray(v) ? (v as TlObject) : {});
const arr = (v: TlValue | undefined): TlObject[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as TlObject[]) : []);
const n = (v: TlValue | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const s = (v: TlValue | undefined): string => (v === null || v === undefined ? "" : String(v));

const COLOR: Record<string, string> = { positive: "text-up", negative: "text-down", neutral: "text-amber-500" };

function Waiting({ research, what }: { research: ResearchData | null; what: string }) {
  if (research?.error) return <p className="px-5 py-8 text-sm text-muted">Trendlyne {what} not available yet: {research.error}</p>;
  return <p className="px-5 py-8 text-sm text-muted">Fetching {what} from Trendlyne through the office PC…</p>;
}

// ---------- Overview ----------

export function OverviewTab({ quote, daily, research }: { quote: QuoteView | null; daily: Candle[]; research: ResearchData | null }) {
  const perf = performance(daily, quote?.ltp ?? null);
  const best = (side: "buy" | "sell") => quote?.depth[side][0]?.price ?? 0;
  const ov = obj(research?.overview?.datav2);
  const tech = arr(research?.technical?.technicalData ?? research?.overview?.technicalData);
  const yearLow = quote?.week52Low || n(ov.yearLow) || 0;
  const yearHigh = quote?.week52High || n(ov.yearHigh) || 0;
  return (
    <div>
      <Section title="Activity" note={quote?.feedTime ? `Angel · ${formatDateTime(quote.feedTime)}` : undefined}>
        <Stats
          items={[
            ["Open", price(quote?.open)],
            ["High", <span key="h" className="text-up">{price(quote?.high)}</span>],
            ["Low", <span key="l" className="text-down">{price(quote?.low)}</span>],
            ["Previous close", price(quote?.prevClose)],
          ]}
        />
      </Section>
      <Section title="Price details">
        <Stats
          items={[
            ["Average price", price(quote?.avgPrice)],
            ["Volume", quote ? quote.volume.toLocaleString("en-IN") : "–"],
            ["Bid / ask", quote ? `${price(best("buy"))} / ${price(best("sell"))}` : "–"],
            ["Last traded qty", quote ? quote.lastQty.toLocaleString("en-IN") : "–"],
            ["Total buy qty", quote ? quote.totBuyQty.toLocaleString("en-IN") : "–"],
            ["Total sell qty", quote ? quote.totSellQty.toLocaleString("en-IN") : "–"],
          ]}
        />
      </Section>
      {quote && quote.upperCircuit > 0 && (
        <Section title="Lower circuit / upper circuit">
          <Band low={quote.lowerCircuit} high={quote.upperCircuit} at={quote.ltp} lowLabel="low" highLabel="high" />
        </Section>
      )}
      {yearHigh > 0 && (
        <Section title="52-week low / high">
          <Band low={yearLow} high={yearHigh} at={quote?.ltp ?? null} lowLabel="low" highLabel="high" />
        </Section>
      )}
      <Section title="Performance" note="From Angel's daily candles">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {perf.map((p) => (
            <div key={p.label} className="rounded-lg bg-raised px-3 py-2">
              <div className="text-[11.5px] text-muted">{p.label}</div>
              <div className={`text-[14px] font-semibold tabular-nums ${p.pct === null ? "text-muted" : p.pct >= 0 ? "text-up" : "text-down"}`}>{p.pct === null ? "–" : pct(p.pct)}</div>
            </div>
          ))}
        </div>
      </Section>
      {tech.length > 0 && (
        <Section title="Technicals" note="Trendlyne">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tech.map((t) => (
              <div key={s(t.unique_name) || s(t.name)} className="rounded-lg bg-raised px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12.5px] text-muted">{s(t.name)}</span>
                  <span className={`text-[14px] font-semibold tabular-nums ${COLOR[s(t.color)] ?? "text-ink"}`}>{n(t.value) === null ? "–" : formatNumber(n(t.value) as number, 1)}</span>
                </div>
                {s(t.st) && <div className="mt-0.5 text-[11.5px] text-muted">{s(t.st)}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

// ---------- Fundamentals ----------

function Score({ label, value, color, insight }: { label: string; value: number | null; color: string; insight: string }) {
  return (
    <div className="rounded-xl bg-raised p-3">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={`text-[22px] font-semibold tabular-nums ${COLOR[color] ?? "text-ink"}`}>{value === null ? "–" : Math.round(value)}</div>
      <div className="text-[12px] text-muted">{insight}</div>
    </div>
  );
}

export function FundamentalsTab({ research }: { research: ResearchData | null }) {
  const o = research?.overview;
  if (!o) return <Waiting research={research} what="fundamentals" />;
  const stockRow = Array.isArray(o.stockData) ? (o.stockData as TlValue[]) : [];
  const headers = arr(o.stockHeaders).map((h) => s(h.unique_name));
  const sd: Record<string, TlValue> = {};
  headers.forEach((h, i) => (sd[h] = stockRow[i] ?? null));
  const fund = arr(o.fundamentalData);
  const fc = obj(o.forcasterData);
  const recos = arr(fc.RECOMMENDATION);
  const reco = recos[recos.length - 1];
  const target = obj(obj(obj(fc.TARGET_PRICE).TARGET_PRICE_FORECAST).ANNUAL);
  const broker = obj(o.brokerSummaryData);
  const pe = obj(o.pe_valuation_data);
  const peNow = obj(pe.PEchartData);
  const peFwd = obj(pe.ForwardPEchartData);
  const summary = Array.isArray(o.summaryData) ? (o.summaryData as TlValue[][]).slice(1) : [];
  const promoter = Array.isArray(obj(o.shBarChartData).Promoter) ? (obj(o.shBarChartData).Promoter as TlValue[][]).slice(1) : [];
  const swot = obj(obj(o.SWOTData).tableData);
  const check = obj(o.investmentChecklist);
  const sector = obj(o.sectorIndustryData);
  const about = s(obj(o.corporateInfo).companyInfo) || s(obj(o.manualInsight).shorttext);
  const recoText = s(obj(reco?.RECO_TEXT as TlValue).value) || s(reco?.AVG_RECO_TEXT);
  const analysts = n(reco?.NUMBER_OF_ANALYSTS);

  return (
    <div>
      <Section title="Trendlyne scores" note={s(o.lastUpdated) ? `Trendlyne · ${s(o.lastUpdated)}` : "Trendlyne"}>
        <div className="grid gap-2 sm:grid-cols-3">
          <Score label="Durability" value={n(sd.d_value)} color={s(sd.d_color)} insight={s(sd.d_insight)} />
          <Score label="Valuation" value={n(sd.v_value)} color={s(sd.v_color)} insight={s(sd.v_insight)} />
          <Score label="Momentum" value={n(sd.m_value)} color={s(sd.m_color)} insight={s(sd.m_insight)} />
        </div>
        {s(sd.DVM_classification_text) && <p className="mt-2 text-[13px] text-muted">{s(sd.DVM_classification_text)} · {s(sector.sectorName)} · {s(sector.industryName)}</p>}
      </Section>

      <Section title="Analyst view">
        <Stats
          items={[
            ["Consensus", recoText || "–"],
            ["Analysts", analysts === null ? "–" : String(analysts)],
            ["Target price (FY ahead)", n(target.AVG) === null ? "–" : price(n(target.AVG))],
            ["Brokers covering", n(broker.broker_covered) === null ? "–" : String(n(broker.broker_covered))],
          ]}
        />
      </Section>

      {fund.length > 0 && (
        <Section title="Fundamental ratios">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {fund.map((f) => (
              <div key={s(f.unique_name)} className="rounded-lg bg-raised px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12.5px] text-muted">{s(f.title) || s(f.name)}</span>
                  <span className={`text-[14px] font-semibold tabular-nums ${COLOR[s(f.color)] ?? "text-ink"}`}>
                    {n(f.value) === null ? "–" : formatNumber(n(f.value) as number, 2)}
                    {s(f.unit) ? ` ${s(f.unit).replace(/^Cr\.?$/, "crore")}` : ""}
                  </span>
                </div>
                {s(f.lt) && <div className="mt-0.5 text-[11.5px] text-muted">{s(f.lt)}</div>}
              </div>
            ))}
          </div>
        </Section>
      )}

      {(n(peNow.attr1_val) !== null || n(peFwd.attr1_val) !== null) && (
        <Section title={s(pe.title) || "PE valuation check"}>
          <Stats
            items={[
              ["Fair price on 5-year average PE", price(n(peNow.attr1_val))],
              ["Upside on that basis", n(peNow.attr2_val) === null ? "–" : pct(n(peNow.attr2_val) as number)],
              ["Fair price on 1-year forward EPS", price(n(peFwd.attr1_val))],
              ["Verdict", s(peNow.st) || "–"],
            ]}
          />
          {s(pe.PEInsight) && <p className="mt-2 text-[12px] text-muted">{s(pe.PEInsight)}</p>}
        </Section>
      )}

      {summary.length > 0 && (
        <Section title="Shareholding" note={promoter.length ? `Latest ${s(promoter[promoter.length - 1]?.[0])}` : undefined}>
          <div className="space-y-2">
            {summary.map((r) => (
              <div key={s(r[0])} className="flex items-center gap-3">
                <span className="w-32 shrink-0 text-[13px] text-muted">{s(r[0])}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                  <div className="h-full rounded-full bg-brand-blue" style={{ width: `${Math.min(100, n(r[1]) ?? 0)}%` }} />
                </div>
                <span className="w-14 shrink-0 text-right text-[13px] font-semibold tabular-nums text-ink">{n(r[1]) === null ? "–" : `${(n(r[1]) as number).toFixed(2)}%`}</span>
              </div>
            ))}
          </div>
          {promoter.length > 1 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[480px] text-[12.5px]">
                <thead>
                  <tr className="text-left text-muted">
                    <th className="py-1 font-medium">Quarter</th>
                    <th className="py-1 text-right font-medium">Promoter %</th>
                    <th className="py-1 text-right font-medium">Pledged % of promoter</th>
                  </tr>
                </thead>
                <tbody>
                  {promoter.slice(-6).map((r) => (
                    <tr key={s(r[0])} className="border-t border-line">
                      <td className="py-1.5">{s(r[0])}</td>
                      <td className="py-1.5 text-right tabular-nums">{n(r[1])?.toFixed(2) ?? "–"}</td>
                      <td className={`py-1.5 text-right tabular-nums ${(n(r[3]) ?? 0) > 0 ? "text-down" : ""}`}>{n(r[3])?.toFixed(2) ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      )}

      {Object.keys(swot).length > 0 && (
        <Section title="Strengths and weaknesses" note={s(check.insight)}>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["strengths", "Strengths", "text-up"],
                ["weaknesses", "Weaknesses", "text-down"],
                ["opportunities", "Opportunities", "text-ink"],
                ["threats", "Threats", "text-ink"],
              ] as const
            ).map(([k, label, cls]) => {
              const rows = Array.isArray(swot[k]) ? (swot[k] as TlValue[][]) : [];
              if (!rows.length) return null;
              return (
                <div key={k} className="rounded-xl bg-raised p-3">
                  <div className={`mb-1.5 text-[13px] font-semibold ${cls}`}>
                    {label} ({rows.length})
                  </div>
                  <ul className="space-y-1 text-[12.5px] text-ink">
                    {rows.slice(0, 8).map((r) => (
                      <li key={s(r[0])}>{s(r[1])}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {about && (
        <Section title="About the company">
          <p className="text-[13.5px] leading-relaxed text-ink">{about}</p>
        </Section>
      )}
    </div>
  );
}

// ---------- News & events ----------

const EVENT_TABLES: { key: string; label: string; cols: [string, string][] }[] = [
  { key: "dividend", label: "Dividends", cols: [["exdate", "Ex-date"], ["amount", "Per share (₹)"], ["dividend_type", "Type"], ["record_date", "Record date"]] },
  { key: "bonus", label: "Bonus", cols: [["exdate", "Ex-date"], ["ratiotext", "Ratio"], ["record_date", "Record date"]] },
  { key: "split", label: "Splits", cols: [["exdate", "Ex-date"], ["ratiotext", "Ratio"], ["record_date", "Record date"]] },
  { key: "rights", label: "Rights", cols: [["exDate", "Ex-date"], ["remarks", "Details"]] },
  { key: "boardMeeting", label: "Board meetings", cols: [["board_meet_date", "Date"], ["purpose", "Purpose"]] },
];

export function NewsTab({ research }: { research: ResearchData | null }) {
  const news = arr(research?.news?.newsList);
  const ev = research?.events;
  if (!news.length && !ev) return <Waiting research={research} what="news and events" />;
  return (
    <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <Section title="News and exchange filings" note="Trendlyne">
        {news.length === 0 ? (
          <p className="text-sm text-muted">No recent news.</p>
        ) : (
          <ul className="space-y-3">
            {news.map((x) => (
              <li key={s(x.url) + s(x.pubDate)} className="rounded-xl bg-raised p-3">
                <div className="mb-1 flex flex-wrap gap-x-2 text-[11.5px] text-muted">
                  <span>{s(x.pubDate) ? formatDateTime(s(x.pubDate)) : ""}</span>
                  <span>{s(x.postType)}</span>
                  <span>{s(x.source)}</span>
                </div>
                <a href={s(x.pdfUrl) || s(x.url)} target="_blank" rel="noreferrer" className="text-[13.5px] font-semibold text-ink hover:text-brand-blue">
                  {s(x.title)}
                </a>
                {s(x.description) && s(x.description) !== s(x.title) && <p className="mt-1 line-clamp-3 text-[12.5px] text-muted">{s(x.description)}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <div className="lg:border-l lg:border-line">
        {EVENT_TABLES.map((t) => {
          const rows = arr(obj(ev?.[t.key]).tableData);
          if (!rows.length) return null;
          return (
            <Section key={t.key} title={t.label}>
              <div className="overflow-x-auto">
                <table className="w-full text-[12.5px]">
                  <thead>
                    <tr className="text-left text-muted">
                      {t.cols.map(([, h]) => (
                        <th key={h} className="py-1 pr-3 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, t.key === "boardMeeting" ? 8 : 10).map((r, i) => (
                      <tr key={i} className="border-t border-line align-top">
                        {t.cols.map(([c]) => (
                          <td key={c} className="py-1.5 pr-3 text-ink">
                            {/^\d{4}-\d{2}-\d{2}$/.test(s(r[c])) ? formatDate(s(r[c])) : s(r[c]) || "–"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Family holding ----------

export function FamilyTab({ data, ltp, onPanel }: { data: StockWindowData | null; ltp: number | null; onPanel: (p: PanelState) => void }) {
  const fam = data?.family;
  if (!data) return <p className="px-5 py-8 text-sm text-muted">Loading…</p>;
  if (!fam || (!fam.accounts.some((a) => (a.angelQty ?? 0) > 0 || a.booksQty > 0) && !fam.trades.length))
    return <p className="px-5 py-8 text-sm text-muted">No family account holds {data.base} today.</p>;
  const qty = fam.totals.angelQty || fam.totals.booksQty;
  const value = ltp ? qty * ltp : 0;
  const unreal = ltp ? value - fam.totals.invested : 0;
  return (
    <div>
      <Section title="Whole family">
        <Stats
          items={[
            ["Quantity", formatNumber(qty)],
            ["Average cost", price(fam.totals.avgCost)],
            ["Invested", formatINR(fam.totals.invested)],
            ["Current value", ltp ? formatINR(value) : "–"],
            ["Unrealised gain", ltp ? <span key="u" className={unreal >= 0 ? "text-up" : "text-down"}>{formatINR(unreal)}</span> : "–"],
            ["Realised this FY and earlier", formatINR(fam.totals.realised)],
          ]}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => onPanel({ kind: "tax" })} className="h-8 rounded-lg px-3 text-[12.5px] font-medium text-brand-blue ring-1 ring-line">Tax if sold today</button>
          <button type="button" onClick={() => onPanel({ kind: "breakup" })} className="h-8 rounded-lg px-3 text-[12.5px] font-medium text-brand-blue ring-1 ring-line">Quantity breakup</button>
          <button type="button" onClick={() => onPanel({ kind: "order", side: "SELL", price: ltp ?? undefined })} className="h-8 rounded-lg px-3 text-[12.5px] font-medium text-down ring-1 ring-line">Sell from an account</button>
        </div>
      </Section>
      <Section title="By account">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="py-1.5 font-medium">Account</th>
                <th className="py-1.5 text-right font-medium">Angel qty</th>
                <th className="py-1.5 text-right font-medium">Books qty</th>
                <th className="py-1.5 text-right font-medium">Avg cost</th>
                <th className="py-1.5 text-right font-medium">Invested</th>
                <th className="py-1.5 text-right font-medium">Gain now</th>
              </tr>
            </thead>
            <tbody>
              {fam.accounts
                .filter((a) => (a.angelQty ?? 0) > 0 || a.booksQty > 0)
                .map((a) => {
                  const q = a.angelQty ?? a.booksQty;
                  const gain = ltp ? q * ltp - a.invested : null;
                  return (
                    <tr key={a.brokerAccountId} className="border-t border-line">
                      <td className="py-2 text-ink">{a.account}</td>
                      <td className="py-2 text-right tabular-nums">{a.angelQty === null ? "–" : formatNumber(a.angelQty)}</td>
                      <td className={`py-2 text-right tabular-nums ${a.angelQty !== null && a.angelQty !== a.booksQty ? "text-amber-600" : ""}`}>{formatNumber(a.booksQty)}</td>
                      <td className="py-2 text-right tabular-nums">{price(a.angelAvg ?? a.booksAvg)}</td>
                      <td className="py-2 text-right tabular-nums">{formatINR(a.invested)}</td>
                      <td className={`py-2 text-right tabular-nums ${gain === null ? "" : gain >= 0 ? "text-up" : "text-down"}`}>{gain === null ? "–" : formatINR(gain)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Section>
      {fam.trades.length > 0 && (
        <Section title="Trades on record" note="Contract notes, trade reports and Angel fills">
          <div className="max-h-80 overflow-auto">
            <table className="w-full min-w-[560px] text-[12.5px]">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 font-medium">Date</th>
                  <th className="py-1 font-medium">Account</th>
                  <th className="py-1 font-medium">Side</th>
                  <th className="py-1 text-right font-medium">Qty</th>
                  <th className="py-1 text-right font-medium">Price</th>
                </tr>
              </thead>
              <tbody>
                {fam.trades.slice(0, 100).map((t) => (
                  <tr key={t.id} className="border-t border-line">
                    <td className="py-1.5">{formatDate(t.date)}</td>
                    <td className="py-1.5">{t.account}</td>
                    <td className={`py-1.5 font-semibold ${t.side === "BUY" ? "text-up" : "text-down"}`}>{t.side === "BUY" ? "Bought" : "Sold"}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatNumber(t.quantity)}</td>
                    <td className="py-1.5 text-right tabular-nums">{price(t.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}

// ---------- Orders ----------

export function OrdersTab({ data }: { data: StockWindowData | null }) {
  if (!data) return <p className="px-5 py-8 text-sm text-muted">Loading…</p>;
  return (
    <div>
      <Section title="Orders for this stock" note="All family accounts, newest first">
        {data.orders.length === 0 ? (
          <p className="text-sm text-muted">No orders yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-[12.5px]">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1 font-medium">Time</th>
                  <th className="py-1 font-medium">Account</th>
                  <th className="py-1 font-medium">Side</th>
                  <th className="py-1 text-right font-medium">Qty (filled)</th>
                  <th className="py-1 text-right font-medium">Limit</th>
                  <th className="py-1 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => {
                  const st = ORDER_STATUS[o.status as DbOrderStatus] ?? { label: o.status };
                  return (
                    <tr key={o.id} className="border-t border-line align-top">
                      <td className="py-1.5 text-muted">{formatDateTime(o.at)}</td>
                      <td className="py-1.5">{o.account}</td>
                      <td className={`py-1.5 font-semibold ${o.side === "BUY" ? "text-up" : "text-down"}`}>{o.side === "BUY" ? "Buy" : "Sell"}</td>
                      <td className="py-1.5 text-right tabular-nums">
                        {formatNumber(o.quantity)}
                        {o.filled ? ` (${formatNumber(o.filled)})` : ""}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{o.limitPrice === null ? "–" : price(o.limitPrice)}</td>
                      <td className="py-1.5">
                        <div className="font-medium text-ink">{st.label}</div>
                        {o.reason && <div className="max-w-[18rem] text-[11.5px] text-muted">{o.reason}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="GTT orders">
        {data.gtts.length === 0 ? (
          <p className="text-sm text-muted">No open GTT orders.</p>
        ) : (
          <ul className="space-y-1.5 text-[13px]">
            {data.gtts.map((g) => (
              <li key={g.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-raised px-3 py-2">
                <span>
                  {g.account} · {g.side === "BUY" ? "Buy" : "Sell"} {formatNumber(g.quantity)} · {g.leg === "STOP_LOSS" ? "stop-loss" : g.leg === "TARGET" ? "target" : "trigger"} {price(g.trigger)}
                </span>
                <span className="text-muted">{g.status.replace(/_/g, " ").toLowerCase()}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
