// The order worker on the office PC. It is the only code that sends orders to
// Angel, so every order leaves from the office's static IP.
//
// For each approved (QUEUED) order it:
//  1. checks that live trading is switched on for the family,
//  2. checks that this PC's public IP is the static IP registered with Angel,
//  3. for a buy, asks Angel for the margin needed and the funds available
//     (getRMS) and stops only if Angel lacks the funds,
//  4. for a delivery sell, checks the shares are in the Angel holding,
//  5. sends a LIMIT, DAY, regular order with our order tag,
// then tracks it until it is executed, rejected or cancelled.
//
// So that an order does not fail for a passing reason, a check that gets no
// answer (network, Angel busy, rate limit) is retried for up to a minute
// before the order is rejected, and a placement whose reply was lost is
// matched against Angel's order book by its tag before it is ever sent again.
import { Prisma, type PrismaClient } from "@prisma/client";
import { rejectionReasonFor } from "../../../../src/lib/trading/angelRules";
import { findActiveHalt, haltMessage } from "../../../../src/lib/trading/killSwitch";
import { recordStatusChange } from "../../../../src/lib/trading/orderLog";
import type { AccountSessions, LinkedAccount } from "./accounts";
import { type EngineConfig, log } from "./config";
import { AngelApiError } from "./smartApi";
import { applyBrokerRow, syncOrderBook } from "./sync";

const formatInr = (n: number) => `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const IP_SERVICES = [process.env.FWOS_PUBLIC_IP_URL ?? "https://api.ipify.org", "https://checkip.amazonaws.com", "https://ifconfig.me/ip"];
let ipCache: { ip: string; at: number } | null = null;
async function publicIp(): Promise<string> {
  if (ipCache && Date.now() - ipCache.at < 5 * 60_000) return ipCache.ip;
  let lastError: unknown = null;
  for (const url of IP_SERVICES) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      const ip = (await res.text()).trim();
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
        ipCache = { ip, at: Date.now() };
        return ip;
      }
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("No IP service answered");
}

/** Errors worth retrying: no answer, Angel busy or rate limited. Angel refusing an order is not one. */
export function isTransient(error: unknown): boolean {
  if (!(error instanceof AngelApiError)) return true;
  return error.code === "RATE_LIMIT" || /^HTTP5\d\d$/.test(error.code) || error.code === "AB1004" || (error.httpStatus ?? 0) >= 500;
}

/** Thrown inside send() to put the order back in the queue for a later try. */
class RetryLater extends Error {}

const RETRY_FOR_MS = 60_000;
const RECHECK_AFTER_MS = 8_000;
const MAX_PLACEMENTS = 3;

export class OrderWorker {
  private cancelsSent = new Set<string>();
  /** Orders waiting to retry a check: first try and next allowed time. */
  private retries = new Map<string, { since: number; next: number; tries: number; reason: string }>();
  /** Placements sent per order (for lost replies). */
  private placements = new Map<string, { count: number; lastAt: number }>();
  private inFlight = new Set<string>();

  constructor(
    private readonly db: PrismaClient,
    private readonly sessions: AccountSessions,
    private readonly config: EngineConfig,
  ) {}

  private async accountFor(brokerAccountId: string): Promise<LinkedAccount | null> {
    const accounts = await this.sessions.linkedAccounts();
    return accounts.find((a) => a.id === brokerAccountId) ?? null;
  }

  private async liveTradingOn(tenantId: string): Promise<boolean> {
    const flag = await this.db.featureFlag.findUnique({ where: { tenantId_key: { tenantId, key: "controlledTrading" } } });
    return Boolean(flag?.enabled);
  }

  /** Send every approved order, oldest first. */
  async sendQueued(): Promise<void> {
    const queued = await this.db.order.findMany({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: 20 });
    for (const order of queued) {
      const wait = this.retries.get(order.id);
      if (wait && Date.now() < wait.next) continue;
      this.inFlight.add(order.id);
      await this.send(order)
        .catch((error) => log(`Order ${order.id} failed: ${error instanceof Error ? error.message : error}`))
        .finally(() => this.inFlight.delete(order.id));
    }
  }

  /**
   * A check could not be completed for a passing reason: put the order back
   * in the queue and try again shortly, for up to a minute. After that,
   * reject it with the reason.
   */
  private async retryLater(order: { id: string; tenantId: string; status: "SUBMITTING"; symbol: string }, reason: string): Promise<void> {
    const r = this.retries.get(order.id) ?? { since: Date.now(), next: 0, tries: 0, reason };
    r.tries += 1;
    r.reason = reason;
    if (Date.now() - r.since > RETRY_FOR_MS) {
      this.retries.delete(order.id);
      return this.reject(order, `${reason} The office PC kept trying for a minute. Nothing was sent to Angel; submit it again.`, "OTHER");
    }
    r.next = Date.now() + Math.min(1_000 * 2 ** (r.tries - 1), 10_000);
    this.retries.set(order.id, r);
    await recordStatusChange(this.db, order, "QUEUED", "SYSTEM", { statusReason: `${reason} Trying again (attempt ${r.tries + 1}).` });
    log(`Order ${order.id}: ${reason} Retrying.`);
  }

  private async reject(order: { id: string; tenantId: string; status: "SUBMITTING"; symbol: string }, reason: string, category: Prisma.OrderUpdateManyMutationInput["rejectionReason"]) {
    await recordStatusChange(this.db, order, "REJECTED", "SYSTEM", { statusReason: reason, rejectionReason: category });
    log(`Order ${order.id} not sent: ${reason}`);
  }

  private async send(queuedOrder: Awaited<ReturnType<PrismaClient["order"]["findMany"]>>[number]): Promise<void> {
    // Claim the order so nothing else sends it.
    const claimed = await recordStatusChange(this.db, queuedOrder, "SUBMITTING", "SYSTEM", { statusReason: "Sending to Angel" });
    if (!claimed) return;
    const order = { ...queuedOrder, status: "SUBMITTING" as const };

    if (!(await this.liveTradingOn(order.tenantId))) {
      return this.reject(order, "Live trading is switched off in the portal. Nothing was sent to Angel.", "OTHER");
    }
    const halt = await findActiveHalt(this.db, order.tenantId, order.brokerAccountId);
    if (halt) {
      return this.reject(order, haltMessage(halt), "OTHER");
    }
    const account = await this.accountFor(order.brokerAccountId);
    if (!account) {
      return this.reject(order, "This account has no Angel keys in the office vault.", "OTHER");
    }
    // A logged-in Angel session for this account.
    try {
      await this.sessions.client(account);
    } catch (error) {
      if (error instanceof AngelApiError && (error.code === "NOT_IN_VAULT" || error.code === "LOGIN_FAILED")) {
        return this.reject(order, `The office PC could not log in to Angel for ${account.clientCode}: ${error.message}`, "OTHER");
      }
      if (isTransient(error)) return this.retryLater(order, "Angel's login did not answer.");
      return this.reject(order, `The office PC could not log in to Angel for ${account.clientCode}: ${error instanceof Error ? error.message : error}`, "OTHER");
    }
    if (!order.symbolToken || !order.exchange || !order.productType || !order.limitPrice) {
      return this.reject(order, "The order is missing its Angel instrument details.", "OTHER");
    }
    try {
      const ip = await publicIp();
      if (ip !== this.config.staticIp) {
        return this.reject(order, `The office PC is online through ${ip}, not the static IP ${this.config.staticIp} registered with Angel. Check the internet line, then submit again.`, "OTHER");
      }
    } catch {
      return this.retryLater(order, "The office PC could not confirm its internet IP.");
    }

    const quantity = Number(order.quantity);
    const price = Number(order.limitPrice);
    const side = order.side;
    // Pre-trade checks with Angel. A passing failure retries; nothing is sent yet.
    const check = async <T>(what: string, fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (error) {
        if (isTransient(error)) throw new RetryLater(`Angel did not answer the ${what} check.`);
        throw error;
      }
    };
    try {
      if (side === "BUY") {
        // The margin figure is a help, not a gate: if Angel's margin
        // calculator fails, use the order value.
        const needed = await this.sessions
          .withClient(account, (c) =>
            c.marginRequired({ exchange: order.exchange!, token: order.symbolToken!, side, productType: order.productType!, quantity, price }),
          )
          .catch(() => NaN);
        const rms = await check("funds", () => this.sessions.withClient(account, (c) => c.getRms()));
        const available = Number(rms.net ?? rms.availablecash ?? 0);
        const required = Number.isFinite(needed) && needed > 0 ? needed : quantity * price;
        if (available < required) {
          return this.reject(
            order,
            `Angel shows ${formatInr(available)} available; this order needs about ${formatInr(required)}. If you added or withdrew money recently, record it in the Funds Register.`,
            "INSUFFICIENT_FUNDS",
          );
        }
      } else if (order.segment === "EQUITY_CASH" && order.productType === "DELIVERY") {
        const holdings = await check("holdings", () => this.sessions.withClient(account, (c) => c.getAllHolding()));
        const held = holdings
          .filter((h) => String(h.symboltoken) === order.symbolToken || String(h.tradingsymbol) === order.symbol)
          .reduce((sum, h) => sum + Number(h.quantity ?? 0), 0);
        if (held < quantity) {
          return this.reject(order, `Angel shows ${held} shares of ${order.symbol} in this account; the order sells ${quantity}.`, "INSUFFICIENT_HOLDINGS");
        }
      }
    } catch (error) {
      if (error instanceof RetryLater) return this.retryLater(order, error.message);
      if (error instanceof AngelApiError) {
        return this.reject(order, `Angel could not check this order: ${error.message} (${error.code}). Nothing was sent.`, rejectionReasonFor(error.message));
      }
      return this.retryLater(order, "A check with Angel did not finish.");
    }
    this.retries.delete(order.id);
    await this.place(order, account);
  }

  /** Send the order to Angel. A lost reply is resolved from the order book, never by blindly sending again. */
  private async place(
    order: Awaited<ReturnType<PrismaClient["order"]["findMany"]>>[number] & { status: "SUBMITTING" },
    account: LinkedAccount,
  ): Promise<void> {
    const p = this.placements.get(order.id) ?? { count: 0, lastAt: 0 };
    p.count += 1;
    p.lastAt = Date.now();
    this.placements.set(order.id, p);
    try {
      const placed = await this.sessions.withClient(account, (c) =>
        c.placeLimitOrder({
          tradingsymbol: order.symbol,
          symboltoken: order.symbolToken!,
          exchange: order.exchange!,
          transactiontype: order.side,
          producttype: order.productType!,
          quantity: Number(order.quantity),
          price: Number(order.limitPrice),
          ordertag: order.orderTag!,
        }),
      );
      await recordStatusChange(this.db, order, "PLACED", "BROKER", {
        brokerOrderId: placed.orderId,
        brokerUniqueId: placed.uniqueOrderId,
        placedAt: new Date(),
        statusReason: null,
        brokerStatusText: "Sent to Angel",
      });
      this.placements.delete(order.id);
      log(`Order ${order.id} placed with Angel as ${placed.orderId}`);
    } catch (error) {
      if (error instanceof AngelApiError && !isTransient(error)) {
        this.placements.delete(order.id);
        // Angel answered and refused: nothing was placed.
        return this.reject(order, `Angel refused the order: ${error.message} (${error.code})`, rejectionReasonFor(error.message));
      }
      // No clear answer: leave it SUBMITTING. confirmUnanswered() looks for it
      // in Angel's order book by its tag, and only re-sends if it is not there.
      await this.db.order.update({ where: { id: order.id }, data: { statusReason: "No reply from Angel yet. Checking Angel's order book." } });
      log(`Order ${order.id}: no reply from Angel (${error instanceof Error ? error.message : error})`);
    }
  }

  /**
   * Orders sent without a clear reply: find them in Angel's order book by
   * their tag. If Angel has no record after a few seconds, send again (same
   * tag), up to three times in all, then reject with the reason.
   */
  async confirmUnanswered(): Promise<void> {
    const stuck = await this.db.order.findMany({
      where: { status: "SUBMITTING", brokerOrderId: null, updatedAt: { lte: new Date(Date.now() - RECHECK_AFTER_MS) } },
      take: 20,
    });
    for (const order of stuck) {
      if (this.inFlight.has(order.id)) continue;
      const account = await this.accountFor(order.brokerAccountId);
      if (!account) continue;
      this.inFlight.add(order.id);
      try {
        await syncOrderBook(this.db, this.sessions, account);
        const now = await this.db.order.findUnique({ where: { id: order.id } });
        if (!now || now.status !== "SUBMITTING") continue;
        const p = this.placements.get(order.id) ?? { count: 1, lastAt: now.updatedAt.getTime() };
        if (Date.now() - p.lastAt < RECHECK_AFTER_MS) continue;
        if (p.count >= MAX_PLACEMENTS) {
          this.placements.delete(order.id);
          await this.reject(
            { ...now, status: "SUBMITTING" },
            "Angel did not confirm this order after three tries and has no record of it, so nothing was placed. Submit it again.",
            "OTHER",
          );
          continue;
        }
        log(`Order ${order.id}: not in Angel's order book; sending again (try ${p.count + 1})`);
        await this.place({ ...now, status: "SUBMITTING" }, account);
      } catch (error) {
        log(`Checking unanswered order ${order.id} failed: ${error instanceof Error ? error.message : error}`);
      } finally {
        this.inFlight.delete(order.id);
      }
    }
  }

  /** Refresh each open order from Angel's order details API. */
  async trackOpen(): Promise<void> {
    const open = await this.db.order.findMany({
      where: { status: { in: ["PLACED", "PARTIALLY_FILLED"] }, brokerUniqueId: { not: null } },
      take: 50,
    });
    for (const order of open) {
      const account = await this.accountFor(order.brokerAccountId);
      if (!account) continue;
      try {
        const row = await this.sessions.withClient(account, (c) => c.getOrderDetails(order.brokerUniqueId!));
        if (!row) continue;
        await applyBrokerRow(this.db, order, row);
        // New fills: record them as trades straight away.
        if (Number(row.filledshares ?? 0) > Number(order.filledQuantity)) {
          await syncOrderBook(this.db, this.sessions, account);
        }
      } catch (error) {
        log(`Tracking ${order.id} failed: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  /** Send cancellations the portal asked for. */
  async sendCancels(): Promise<void> {
    const wanted = await this.db.order.findMany({
      where: { cancelRequestedAt: { not: null }, status: { in: ["PLACED", "PARTIALLY_FILLED"] }, brokerOrderId: { not: null } },
    });
    for (const order of wanted) {
      if (this.cancelsSent.has(order.id)) continue;
      const account = await this.accountFor(order.brokerAccountId);
      if (!account) continue;
      this.cancelsSent.add(order.id);
      try {
        await this.sessions.withClient(account, (c) => c.cancelOrder(order.brokerOrderId!));
        await this.db.order.update({ where: { id: order.id }, data: { statusReason: "Cancellation sent to Angel" } });
        log(`Cancel sent for ${order.id}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.db.order.update({ where: { id: order.id }, data: { statusReason: `Angel could not cancel: ${message}` } });
      }
    }
  }
}
