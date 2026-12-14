// Answers the portal's EngineRequest rows: option chain, F&O movers, and
// charges + margin estimates. The portal waits a few seconds for the answer;
// a request nobody picked up within a minute is dropped as stale.
import { Prisma, type PrismaClient } from "@prisma/client";
import type {
  EstimateParams,
  EstimateResult,
  MoverRow,
  MoversParams,
  MoversResult,
  OptionChainParams,
  OptionChainResult,
} from "../../../../src/lib/trading/engineRequests";
import { strikesAround } from "../../../../src/lib/trading/optionChain";
import type { AccountSessions } from "./accounts";
import { log } from "./config";
import type { AngelClient } from "./smartApi";
import {
  estimateCharges,
  gainersLosers,
  marginBatch,
  oiBuildUp,
  optionGreeks,
  putCallRatio,
  quoteFull,
} from "./smartApiExtras";

type Row = Record<string, unknown>;
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const STALE_MS = 60_000;
const MOVERS_CACHE_MS = 60_000;

export class RequestWorker {
  private running = 0;
  private moversCache = new Map<string, { at: number; result: MoversResult }>();

  constructor(
    private readonly db: PrismaClient,
    private readonly sessions: AccountSessions,
  ) {}

  /** Pick up waiting requests; up to four run at once. */
  async poll(): Promise<void> {
    await this.db.engineRequest.updateMany({
      where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - STALE_MS) } },
      data: { status: "FAILED", error: "The office PC did not pick this up in time.", completedAt: new Date() },
    });
    if (this.running >= 4) return;
    const waiting = await this.db.engineRequest.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: "asc" },
      take: 4 - this.running,
    });
    for (const req of waiting) {
      const claimed = await this.db.engineRequest.updateMany({
        where: { id: req.id, status: "PENDING" },
        data: { status: "RUNNING", startedAt: new Date() },
      });
      if (claimed.count === 0) continue;
      this.running++;
      void this.handle(req).finally(() => this.running--);
    }
  }

  /** Remove answered requests older than a day. */
  async purge(): Promise<void> {
    await this.db.engineRequest.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
  }

  private async handle(req: { id: string; tenantId: string; kind: string; params: Prisma.JsonValue }): Promise<void> {
    try {
      const result = await this.answer(req);
      await this.db.engineRequest.update({
        where: { id: req.id },
        data: { status: "DONE", result: result as unknown as Prisma.InputJsonValue, completedAt: new Date() },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(`Request ${req.kind} ${req.id} failed: ${message}`);
      await this.db.engineRequest.update({
        where: { id: req.id },
        data: { status: "FAILED", error: message, completedAt: new Date() },
      });
    }
  }

  private preferred = new Map<string, string>();

  /**
   * Market data is the same for every account: use whichever of the tenant's
   * accounts can log in, starting with the one that worked last time.
   */
  private async withMarketClient<T>(tenantId: string, fn: (c: AngelClient) => Promise<T>): Promise<T> {
    const accounts = (await this.sessions.linkedAccounts()).filter((a) => a.tenantId === tenantId);
    if (accounts.length === 0) throw new Error("No family account has Angel keys in the office vault.");
    const last = this.preferred.get(tenantId);
    accounts.sort((a, b) => Number(b.id === last) - Number(a.id === last));
    let lastError: unknown = null;
    for (const account of accounts) {
      try {
        await this.sessions.client(account);
      } catch (error) {
        lastError = error;
        continue;
      }
      this.preferred.set(tenantId, account.id);
      return this.sessions.withClient(account, fn);
    }
    throw new Error(`No family account could log in to Angel: ${lastError instanceof Error ? lastError.message : lastError}`);
  }

  private answer(req: { tenantId: string; kind: string; params: Prisma.JsonValue }): Promise<unknown> {
    const params = req.params as unknown;
    switch (req.kind) {
      case "OPTION_CHAIN":
        return this.optionChain(req.tenantId, params as OptionChainParams);
      case "MOVERS":
        return this.movers(req.tenantId, params as MoversParams);
      case "ESTIMATE":
        return this.estimate(req.tenantId, params as EstimateParams);
      default:
        throw new Error(`Unknown request ${req.kind}.`);
    }
  }

  private async optionChain(tenantId: string, p: OptionChainParams): Promise<OptionChainResult> {
    return this.withMarketClient(tenantId, async (c) => {
      let spot = 0;
      let spotChangePct = 0;
      if (p.underlying) {
        const [u] = await quoteFull(c, [p.underlying]);
        spot = n(u?.ltp);
        spotChangePct = n(u?.percentChange);
      }
      const width = Math.min(Math.max(Math.round(p.width) || 10, 3), 25);
      const keep = new Set(strikesAround(p.contracts.map((x) => x.strike), spot, width));
      const wanted = p.contracts.filter((x) => keep.has(x.strike));
      const [quotes, greeks] = await Promise.all([
        quoteFull(c, wanted.map((x) => ({ exchange: x.exchange, token: x.token }))),
        optionGreeks(c, p.name, p.expiry).catch((error) => {
          // Greeks are missing for some stock options; show prices without them.
          log(`Greeks for ${p.name} ${p.expiry} unavailable: ${error instanceof Error ? error.message : error}`);
          return [] as Row[];
        }),
      ]);
      return { spot, spotChangePct, quotes, greeks, fetchedAt: new Date().toISOString() };
    });
  }

  private async movers(tenantId: string, p: MoversParams): Promise<MoversResult> {
    const expiry = ["NEAR", "NEXT", "FAR"].includes(p.expiry) ? p.expiry : "NEAR";
    const cached = this.moversCache.get(`${tenantId}|${expiry}`);
    if (cached && Date.now() - cached.at < MOVERS_CACHE_MS) return cached.result;
    const toRows = (rows: Row[]): MoverRow[] =>
      rows.map((r) => ({
        symbol: String(r.tradingSymbol ?? r.tradingsymbol ?? ""),
        token: String(r.symbolToken ?? r.symboltoken ?? ""),
        ltp: n(r.ltp),
        changePct: n(r.percentChange),
        oi: n(r.opnInterest),
        oiChange: n(r.netChangeOpnInterest),
      }));
    const result = await this.withMarketClient(tenantId, async (c) => {
      // Different paths have separate rate budgets, so the three groups run side by side.
      const [gl, oi, pcr] = await Promise.all([
        (async () => [
          await gainersLosers(c, "PercPriceGainers", expiry),
          await gainersLosers(c, "PercPriceLosers", expiry),
          await gainersLosers(c, "PercOIGainers", expiry),
          await gainersLosers(c, "PercOILosers", expiry),
        ])(),
        (async () => [
          await oiBuildUp(c, "Long Built Up", expiry),
          await oiBuildUp(c, "Short Built Up", expiry),
          await oiBuildUp(c, "Short Covering", expiry),
          await oiBuildUp(c, "Long Unwinding", expiry),
        ])(),
        putCallRatio(c),
      ]);
      return {
        priceGainers: toRows(gl[0]),
        priceLosers: toRows(gl[1]),
        oiGainers: toRows(gl[2]),
        oiLosers: toRows(gl[3]),
        longBuildUp: toRows(oi[0]),
        shortBuildUp: toRows(oi[1]),
        shortCovering: toRows(oi[2]),
        longUnwinding: toRows(oi[3]),
        pcr: pcr.map((r) => ({ symbol: String(r.tradingSymbol ?? ""), pcr: n(r.pcr) })),
        fetchedAt: new Date().toISOString(),
      };
    });
    this.moversCache.set(`${tenantId}|${expiry}`, { at: Date.now(), result });
    return result;
  }

  private async estimate(tenantId: string, p: EstimateParams): Promise<EstimateResult> {
    const account = (await this.sessions.linkedAccounts()).find((a) => a.id === p.brokerAccountId && a.tenantId === tenantId);
    if (!account) throw new Error("This account has no Angel keys in the office vault.");
    const legs = p.legs.slice(0, 50);
    const tradeValue = legs.reduce((s, l) => s + l.quantity * l.price, 0);
    const notes: string[] = [];
    return this.sessions.withClient(account, async (c) => {
      const [margin, charges] = await Promise.all([
        marginBatch(c, legs).catch((e: unknown) => {
          notes.push(`Margin: ${e instanceof Error ? e.message : e}`);
          return null;
        }),
        estimateCharges(c, legs).catch((e: unknown) => {
          notes.push(`Charges: ${e instanceof Error ? e.message : e}`);
          return null;
        }),
      ]);
      const summary = (charges?.summary ?? {}) as Row;
      const breakup = Array.isArray(summary.breakup) ? (summary.breakup as Row[]) : [];
      return {
        marginRequired: margin ? n(margin.totalMarginRequired) : null,
        charges: charges ? n(summary.total_charges) : null,
        tradeValue,
        chargeBreakup: breakup.map((b) => ({ name: String(b.name ?? ""), amount: n(b.amount) })).filter((b) => b.name),
        notes,
      };
    });
  }
}
