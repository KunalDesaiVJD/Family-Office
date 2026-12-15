import { describe, expect, it } from "vitest";

import { parseTrendlyne, slimNews } from "@/lib/research/trendlyneText";

const overview = JSON.stringify({
  result: [
    "technicalData:",
    "  name | value | color | st | lt | unit | unique_name",
    "  Relative Strength Index | 38.6 | neutral | RSI is mid-range | RSI below 30 | abs | rsi",
    "  Beta 1Month | None | positive | Very Low volatility | Beta | None | beta_1M",
    "summaryData:",
    '  ["Type","Holding","holdingId"], ["Public",66.21,165348950], ["Promoter",27.34,165348930]',
    "fundamentalData:",
    "  name | value | color | st | lt | unit | title | unique_name",
    "  Price to Earnings | 13.8 | neutral | Below industry Median | PE TTM is below |  | PE TTM | PE_TTM",
    "investmentChecklist:",
    "  insight: High rank - 56.5% pass in checklist",
    "  positivesNum: 13",
    "  webviewUrl: https://trendlyne.com/x/",
    "forcasterData:",
    "  EPS:",
    "    ANNUAL:",
    "      ACTUAL | AVG",
    "      5.6 | 5.15",
    "manualInsight:",
    "  shorttext: AvenuesAI Ltd. (formerly known as Infibeam Avenues Ltd.) is ...",
  ].join("\n"),
});

describe("parseTrendlyne", () => {
  it("reads tables, json rows and nested outlines", () => {
    const p = parseTrendlyne(overview);
    const tech = p.technicalData as Record<string, unknown>[];
    expect(tech).toHaveLength(2);
    expect(tech[0]).toMatchObject({ name: "Relative Strength Index", value: 38.6, unique_name: "rsi" });
    expect(tech[1].value).toBeNull();
    expect(p.summaryData).toEqual([["Type", "Holding", "holdingId"], ["Public", 66.21, 165348950], ["Promoter", 27.34, 165348930]]);
    expect((p.fundamentalData as Record<string, unknown>[])[0]).toMatchObject({ unit: null, title: "PE TTM", unique_name: "PE_TTM" });
    expect(p.investmentChecklist).toMatchObject({ positivesNum: 13, webviewUrl: "https://trendlyne.com/x/" });
    expect(((p.forcasterData as Record<string, Record<string, unknown>>).EPS.ANNUAL as unknown[])[0]).toEqual({ ACTUAL: 5.6, AVG: 5.15 });
    expect((p.manualInsight as Record<string, unknown>).shorttext).toContain("formerly known");
  });

  it("keeps rows aligned when free text holds the separator, and trims news", () => {
    const raw = [
      "newsList:",
      "  pubDate | title | description | descriptionHTML | url",
      "  2026-12-07T09:22:15+00:00 | Results | Revenue up | Result PDF | <p>a | b</p> | https://x/1",
      "  2026-12-06T09:22:15+00:00 | AGM | Outcome | Outcome | https://x/2",
    ].join("\n");
    const news = slimNews(parseTrendlyne(raw)).newsList as Record<string, string>[];
    expect(news).toHaveLength(2);
    expect(news[0].url).toBe("https://x/1");
    expect(news[1]).toMatchObject({ title: "AGM", url: "https://x/2" });
  });

  it("reads event tables nested under a section", () => {
    const p = parseTrendlyne("dividend:\n  tableData:\n    exdate | amount | dividend_type\n    2024-08-07 | 0.05 | FINAL\n  insights:\n    Declared 7 dividends.\n  isCurtailed: False");
    const d = p.dividend as Record<string, unknown>;
    expect(d.tableData).toEqual([{ exdate: "2024-08-07", amount: 0.05, dividend_type: "FINAL" }]);
    expect(d.insights).toBe("Declared 7 dividends.");
    expect(d.isCurtailed).toBe(false);
  });
});
