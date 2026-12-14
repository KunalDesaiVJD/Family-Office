// GTT worker on the office PC. Creates approved (QUEUED) rules at Angel,
// cancels rules the portal asked to cancel, and checks active rules every
// 30 seconds. For a target + stop-loss pair (same ocoGroupId), when one leg
// triggers the other is cancelled, so only one of them can ever fill.
import type { GttRule, GttStatus, PrismaClient } from "@prisma/client";
import { appendAudit } from "../../../../src/lib/auditChain";
import { mapGttStatus } from "../../../../src/lib/trading/gttRules";
import { findActiveHalt, haltMessage } from "../../../../src/lib/trading/killSwitch";
import type { AccountSessions, LinkedAccount } from "./accounts";
import { log } from "./config";
import { AngelApiError } from "./smartApi";
import { gttCancel, gttCreate, gttDetails } from "./smartApiExtras";

export class GttWorker {
  private lastCheck = 0;

  constructor(
    private readonly db: PrismaClient,
    private readonly sessions: AccountSessions,
  ) {}

  private async account(id: string): Promise<LinkedAccount | null> {
    return (await this.sessions.linkedAccounts()).find((a) => a.id === id) ?? null;
  }

  /** Move a rule to a new status only if it is still where we read it, with an audit entry. */
  private async move(rule: GttRule, to: GttStatus, data: Partial<Pick<GttRule, "statusReason" | "brokerRuleId" | "brokerStatusText" | "triggeredAt">>): Promise<boolean> {
    const res = await this.db.gttRule.updateMany({ where: { id: rule.id, status: rule.status }, data: { ...data, status: to } });
    if (res.count === 0) return false;
    await appendAudit(this.db, {
      tenantId: rule.tenantId,
      actor: "office-pc",
      action: `GTT_${to}`,
      entity: `GTT · ${rule.symbol} · ${rule.id}`,
      detail: data.statusReason ?? undefined,
    });
    return true;
  }

  async sendQueued(): Promise<void> {
    const queued = await this.db.gttRule.findMany({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: 10 });
    for (const rule of queued) {
      const flag = await this.db.featureFlag.findUnique({ where: { tenantId_key: { tenantId: rule.tenantId, key: "controlledTrading" } } });
      if (!flag?.enabled) {
        await this.move(rule, "REJECTED", { statusReason: "Live trading is switched off in the portal. Nothing was sent to Angel." });
        continue;
      }
      const halt = await findActiveHalt(this.db, rule.tenantId, rule.brokerAccountId);
      if (halt) {
        await this.move(rule, "REJECTED", { statusReason: haltMessage(halt) });
        continue;
      }
      const account = await this.account(rule.brokerAccountId);
      if (!account) {
        await this.move(rule, "REJECTED", { statusReason: "This account has no Angel keys in the office vault." });
        continue;
      }
      try {
        const id = await this.sessions.withClient(account, (c) =>
          gttCreate(c, {
            tradingsymbol: rule.symbol,
            symboltoken: rule.symbolToken,
            exchange: rule.exchange,
            transactiontype: rule.side,
            producttype: rule.productType,
            price: Number(rule.limitPrice),
            qty: Number(rule.quantity),
            triggerprice: Number(rule.triggerPrice),
            timeperiod: rule.validDays,
          }),
        );
        await this.move(rule, "ACTIVE", { brokerRuleId: id, statusReason: "Active at Angel; waiting for the trigger price." });
        log(`GTT ${rule.id} created at Angel as ${id}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof AngelApiError) {
          await this.move(rule, "REJECTED", { statusReason: `Angel refused the GTT: ${message} (${error.code})` });
        } else {
          log(`GTT ${rule.id}: no reply from Angel (${message}); will retry`);
        }
      }
    }
  }

  async sendCancels(): Promise<void> {
    const wanted = await this.db.gttRule.findMany({ where: { status: "CANCEL_REQUESTED" }, take: 10 });
    for (const rule of wanted) {
      if (!rule.brokerRuleId) {
        await this.move(rule, "CANCELLED", { statusReason: rule.statusReason ?? "Cancelled before it reached Angel." });
        continue;
      }
      const account = await this.account(rule.brokerAccountId);
      if (!account) continue;
      try {
        await this.sessions.withClient(account, (c) => gttCancel(c, rule.brokerRuleId!, rule.symbolToken, rule.exchange));
        await this.move(rule, "CANCELLED", { statusReason: rule.statusReason ?? "Cancelled at Angel." });
      } catch (error) {
        log(`GTT cancel ${rule.id} failed: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  /** Every 30 seconds: read each active rule's status at Angel. */
  async track(): Promise<void> {
    if (Date.now() - this.lastCheck < 30_000) return;
    this.lastCheck = Date.now();
    const active = await this.db.gttRule.findMany({ where: { status: "ACTIVE", brokerRuleId: { not: null } }, take: 100 });
    for (const rule of active) {
      const account = await this.account(rule.brokerAccountId);
      if (!account) continue;
      try {
        const row = await this.sessions.withClient(account, (c) => gttDetails(c, rule.brokerRuleId!));
        const text = String(row?.status ?? "");
        const mapped = mapGttStatus(text);
        if (!mapped || mapped === "ACTIVE") {
          if (text && text !== rule.brokerStatusText) await this.db.gttRule.update({ where: { id: rule.id }, data: { brokerStatusText: text } });
          continue;
        }
        const reason =
          mapped === "TRIGGERED"
            ? "Triggered: Angel placed the limit order. Track it in the order book."
            : mapped === "EXPIRED"
              ? "Expired at Angel without triggering."
              : "Cancelled at Angel.";
        const moved = await this.move(rule, mapped, {
          brokerStatusText: text,
          statusReason: reason,
          triggeredAt: mapped === "TRIGGERED" ? new Date() : null,
        });
        if (moved && mapped === "TRIGGERED" && rule.ocoGroupId) {
          await this.db.gttRule.updateMany({
            where: { ocoGroupId: rule.ocoGroupId, id: { not: rule.id }, status: { in: ["ACTIVE", "QUEUED", "PENDING_APPROVAL"] } },
            data: { status: "CANCEL_REQUESTED", statusReason: `The ${rule.leg === "TARGET" ? "target" : "stop-loss"} leg triggered, so this leg is cancelled.` },
          });
        }
      } catch (error) {
        log(`GTT check ${rule.id} failed: ${error instanceof Error ? error.message : error}`);
      }
    }
  }
}
