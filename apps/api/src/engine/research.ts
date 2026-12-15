// Trendlyne research for the stock window, fetched on the office PC.
//
// The Trendlyne MCP address (it carries the family's access token) is read
// from the Credentials folder on this PC each time it is needed. It is never
// logged, stored in the database, or sent anywhere but Trendlyne itself.
//
// The portal marks a StockResearch row "requested" when someone opens a stock;
// this worker refreshes requested rows that are older than their time-to-live,
// and keeps every family holding's overview and events warm.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";

import { baseSymbol } from "../../../../src/lib/portfolio/stockView";
import { parseTrendlyne, slimNews, type TlObject } from "../../../../src/lib/research/trendlyneText";
import { log } from "./config";

export const RESEARCH_KINDS = ["overview", "technical", "news", "events"] as const;
export type ResearchKind = (typeof RESEARCH_KINDS)[number];

const TTL_MS: Record<ResearchKind, number> = {
  overview: 6 * 3600_000,
  technical: 3600_000,
  news: 30 * 60_000,
  events: 12 * 3600_000,
};
/** A stock window keeps its rows fresh while open (the portal re-marks them). */
const REQUEST_WINDOW_MS = 15 * 60_000;
const FAILED_RETRY_MS = 10 * 60_000;

function urlFile(): string {
  return process.env.FWOS_TRENDLYNE_MCP_FILE ?? join("F:", "Family Office", "Credentials", "Trendlyne MCP.txt");
}

/** Error text with the address (and its token) removed. */
function scrub(message: string, url: string): string {
  let out = message;
  if (url) out = out.split(url).join("<trendlyne>");
  return out.replace(/token=[^&\s"']+/gi, "token=<hidden>");
}

class TrendlyneMcp {
  private url = "";
  private readAt = 0;
  private session: string | null = null;
  private nextId = 1;

  private address(): string {
    if (!this.url || Date.now() - this.readAt > 10 * 60_000) {
      const text = readFileSync(urlFile(), "utf8").trim().split(/\r?\n/)[0]?.trim() ?? "";
      if (!/^https:\/\//.test(text)) throw new Error("The Trendlyne MCP file does not hold an https address.");
      if (text !== this.url) this.session = null;
      this.url = text;
      this.readAt = Date.now();
    }
    return this.url;
  }

  private async post(body: object): Promise<{ status: number; session: string | null; payload: unknown }> {
    const url = this.address();
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (this.session) headers["Mcp-Session-Id"] = this.session;
    let res: Response;
    try {
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
    } catch (error) {
      throw new Error(scrub(`Trendlyne unreachable: ${error instanceof Error ? error.message : error}`, url));
    }
    const text = await res.text();
    let payload: unknown = null;
    if (text.trim()) {
      // Streamable HTTP answers either JSON or one SSE "data:" event.
      const data = text.includes("data:")
        ? text
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim())
            .pop() ?? ""
        : text;
      try {
        payload = JSON.parse(data);
      } catch {
        payload = null;
      }
    }
    return { status: res.status, session: res.headers.get("mcp-session-id"), payload };
  }

  private async initialize(): Promise<void> {
    this.session = null;
    const r = await this.post({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "family-wealth-os-engine", version: "1" } },
    });
    if (r.status >= 400) throw new Error(`Trendlyne refused the connection (HTTP ${r.status}). The key may have expired.`);
    this.session = r.session;
    await this.post({ jsonrpc: "2.0", method: "notifications/initialized" });
  }

  /** Call one tool; returns its text answer. */
  async call(name: string, args: Record<string, unknown>): Promise<string> {
    if (!this.session) await this.initialize();
    let r = await this.post({ jsonrpc: "2.0", id: this.nextId++, method: "tools/call", params: { name, arguments: args } });
    if (r.status === 404 || r.status === 400) {
      await this.initialize();
      r = await this.post({ jsonrpc: "2.0", id: this.nextId++, method: "tools/call", params: { name, arguments: args } });
    }
    if (r.status >= 400) throw new Error(`Trendlyne answered HTTP ${r.status}.`);
    const msg = r.payload as { error?: { message?: string }; result?: { isError?: boolean; content?: { type: string; text?: string }[] } } | null;
    if (msg?.error) throw new Error(`Trendlyne: ${msg.error.message ?? "error"}`);
    const text = (msg?.result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
    if (msg?.result?.isError) throw new Error(`Trendlyne: ${text.slice(0, 200) || "tool error"}`);
    return text;
  }
}

export class ResearchWorker {
  private readonly mcp = new TrendlyneMcp();
  private warmedAt = 0;

  constructor(private readonly db: PrismaClient) {}

  /** Fetch one stock's research of one kind and store it parsed. */
  async fetchOne(symbol: string, kind: ResearchKind): Promise<TlObject> {
    const text = await this.mcp.call("get_overview_news_corp_events", { stock_code: symbol, type: kind });
    const parsed = parseTrendlyne(text);
    return kind === "news" ? slimNews(parsed) : parsed;
  }

  /** Refresh requested rows that are stale. Runs every few seconds; a few rows per run. */
  async refresh(): Promise<void> {
    const now = Date.now();
    const rows = await this.db.stockResearch.findMany({
      where: { requestedAt: { gte: new Date(now - REQUEST_WINDOW_MS) } },
      orderBy: { requestedAt: "desc" },
      take: 50,
    });
    const due = rows.filter((r) => {
      if (!r.fetchedAt) return true;
      const age = now - r.fetchedAt.getTime();
      return r.error ? age > FAILED_RETRY_MS : age > (TTL_MS[r.kind as ResearchKind] ?? TTL_MS.overview);
    });
    for (const row of due.slice(0, 4)) {
      try {
        const data = await this.fetchOne(row.symbol, row.kind as ResearchKind);
        await this.db.stockResearch.update({ where: { id: row.id }, data: { data: data as Prisma.InputJsonValue, error: null, fetchedAt: new Date() } });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.db.stockResearch.update({ where: { id: row.id }, data: { error: message.slice(0, 300), fetchedAt: new Date() } });
        log(`Trendlyne ${row.kind} for ${row.symbol} failed: ${message}`);
      }
    }
  }

  /** Every six hours: queue overview and events for every stock the family holds. */
  async warmHoldings(): Promise<void> {
    if (Date.now() - this.warmedAt < 6 * 3600_000) return;
    this.warmedAt = Date.now();
    const snaps = await this.db.holdingSnapshot.findMany({
      where: { asOf: { gte: new Date(Date.now() - 7 * 86_400_000) } },
      select: { instrument: { select: { symbol: true } } },
      distinct: ["instrumentId"],
    });
    const symbols = [...new Set(snaps.map((s) => baseSymbol(s.instrument.symbol)).filter(Boolean))];
    const now = new Date();
    for (const symbol of symbols) {
      for (const kind of ["overview", "events"] as const) {
        await this.db.stockResearch.upsert({
          where: { symbol_kind: { symbol, kind } },
          update: { requestedAt: now },
          create: { symbol, kind, requestedAt: now },
        });
      }
    }
    log(`Trendlyne: queued research for ${symbols.length} held stocks`);
  }
}
