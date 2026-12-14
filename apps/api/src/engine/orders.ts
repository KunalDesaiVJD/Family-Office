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
import { Prisma, type PrismaClient } from "@prisma/client";
import { rejectionReasonFor } from "../../../../src/lib/trading/angelRules";
import { findActiveHalt, haltMessage } from "../../../../src/lib/trading/killSwitch";
import { recordStatusChange } from "../../../../src/lib/trading/orderLog";
import type { AccountSessions, LinkedAccount } from "./accounts";
import { type EngineConfig, log } from "./config";
import { AngelApiError } from "./smartApi";
import { applyBrokerRow, syncOrderBook } from "./sync";

const formatInr = (n: number) => `Rs ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

let ipCache: { ip: string; at: number } | null = null;
async function publicIp(): Promise<string> {
  if (ipCache && Date.now() - ipCache.at < 5 * 60_000) return ipCache.ip;
  const res = await fetch(process.env.FWOS_PUBLIC_IP_URL ?? "https://api.ipify.org", { signal: AbortSignal.timeout(10_000) });
  const ip = (await res.text()).trim();
  ipCache = { ip, at: Date.now() };
  return ip;
}

export class OrderWorker {
  private cancelsSent = new Set<string>();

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
      await this.send(order).catch((error) => log(`Order ${order.id} failed: ${error instanceof Error ? error.message : error}`));
    }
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
    if (!order.symbolToken || !order.exchange || !order.productType || !order.limitPrice) {
      return this.reject(order, "The order is missing its Angel instrument details.", "OTHER");
    }
    try {
      const ip = await publicIp();
      if (ip !== this.config.staticIp) {
        return this.reject(order, `The office PC is online through ${ip}, not the static IP ${this.config.staticIp} registered with Angel. Check the internet line, then submit again.`, "OTHER");
      }
    } catch {
      return this.reject(order, "The office PC could not confirm its internet IP. Nothing was sent to Angel.", "OTHER");
    }

    const quantity = Number(order.quantity);
    const price = Number(order.limitPrice);
    const side = order.side;
    try {
      if (side === "BUY") {
        const needed = await this.sessions.withClient(account, (c) =>
          c.marginRequired({ exchange: order.exchange!, token: order.symbolToken!, side, productType: order.productType!, quantity, price }),
        );
        const rms = await this.sessions.withClient(account, (c) => c.getRms());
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
        const holdings = await this.sessions.withClient(account, (c) => c.getAllHolding());
        const held = holdings
          .filter((h) => String(h.symboltoken) === order.symbolToken || String(h.tradingsymbol) === order.symbol)
          .reduce((sum, h) => sum + Number(h.quantity ?? 0), 0);
        if (held < quantity) {
          return this.reject(order, `Angel shows ${held} shares of ${order.symbol} in this account; the order sells ${quantity}.`, "INSUFFICIENT_HOLDINGS");
        }
      }

      const placed = await this.sessions.withClient(account, (c) =>
        c.placeLimitOrder({
          tradingsymbol: order.symbol,
          symboltoken: order.symbolToken!,
          exchange: order.exchange!,
          transactiontype: side,
          producttype: order.productType!,
          quantity,
          price,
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
      log(`Order ${order.id} placed with Angel as ${placed.orderId}`);
    } catch (error) {
      if (error instanceof AngelApiError) {
        // Angel answered and refused: nothing was placed.
        return this.reject(order, `Angel refused the order: ${error.message} (${error.code})`, rejectionReasonFor(error.message));
      }
      // No answer (network): leave it SUBMITTING; the order-book sync finds it
      // by its tag or reports after two minutes that Angel never got it.
      await this.db.order.update({ where: { id: order.id }, data: { statusReason: "No reply from Angel yet. Checking the order book." } });
      log(`Order ${order.id}: no reply from Angel (${error instanceof Error ? error.message : error})`);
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
