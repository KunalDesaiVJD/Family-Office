// One Angel session per linked broker account. Logs in each morning with the
// vault's MPIN and a fresh TOTP code, and again whenever Angel says the session
// has ended. Sessions live only in this process's memory.
import type { PrismaClient } from "@prisma/client";
import { appendAudit } from "../../../../src/lib/auditChain";
import { type EngineConfig, log } from "./config";
import { AngelApiError, AngelClient } from "./smartApi";
import { readVault } from "./vault";

export interface LinkedAccount {
  id: string;
  tenantId: string;
  clientCode: string;
  ownerName: string;
}

/** Start of today in India (UTC+05:30), as epoch milliseconds. */
export function istMidnight(now = Date.now()): number {
  const offset = 330 * 60_000;
  return Math.floor((now + offset) / 86_400_000) * 86_400_000 - offset;
}

/** Minutes since midnight in India. */
export function istMinutes(now = Date.now()): number {
  return Math.floor(((now + 330 * 60_000) % 86_400_000) / 60_000);
}

export class AccountSessions {
  private clients = new Map<string, AngelClient>();
  private failures = new Map<string, { at: number; message: string }>();

  constructor(
    private readonly db: PrismaClient,
    private readonly config: EngineConfig,
  ) {}

  /** Angel accounts linked to a vault entry (credentialRef "vault:angel/<client code>"). */
  async linkedAccounts(): Promise<LinkedAccount[]> {
    const rows = await this.db.brokerAccount.findMany({
      where: { credentialRef: { startsWith: "vault:angel/" } },
      select: { id: true, tenantId: true, clientCode: true, ownerName: true },
    });
    return rows.map((r) => ({ ...r, clientCode: r.clientCode.toUpperCase() }));
  }

  /** A logged-in client for the account, logging in if needed. */
  async client(account: LinkedAccount): Promise<AngelClient> {
    let client = this.clients.get(account.id);
    const stale = client && client.loginTime < istMidnight();
    if (!client || !client.hasSession || stale) {
      const failure = this.failures.get(account.id);
      // After a failed login, wait 10 minutes before trying again, so a wrong
      // MPIN or TOTP seed does not lock the Angel account.
      if (failure && Date.now() - failure.at < 10 * 60_000) {
        throw new AngelApiError("LOGIN_FAILED", failure.message);
      }
      const vault = readVault(this.config);
      const credential = vault.get(account.clientCode);
      if (!credential) {
        throw new AngelApiError("NOT_IN_VAULT", `No Angel keys in the office vault for ${account.clientCode}.`);
      }
      client ??= new AngelClient(this.config, credential);
      client.updateCredential(credential);
      try {
        await client.login();
        this.failures.delete(account.id);
        this.clients.set(account.id, client);
        log(`Logged in to Angel as ${account.clientCode}`);
        await this.db.brokerAccount.update({
          where: { id: account.id },
          data: { connectionStatus: "CONNECTED", pendingAuth: false, syncError: null },
        });
        await appendAudit(this.db, {
          tenantId: account.tenantId,
          actor: "office-pc",
          action: "ANGEL_LOGIN",
          entity: `Broker account · ${account.clientCode}`,
          detail: "Automatic Angel login from the office PC",
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.failures.set(account.id, { at: Date.now(), message: `Angel login failed: ${message}` });
        await this.db.brokerAccount.update({
          where: { id: account.id },
          data: { connectionStatus: "AUTH_REQUIRED", pendingAuth: true, syncError: `Angel login failed: ${message}` },
        });
        throw error;
      }
    }
    return client;
  }

  /** Run a call, logging in again once if Angel says the session ended. */
  async withClient<T>(account: LinkedAccount, fn: (c: AngelClient) => Promise<T>): Promise<T> {
    const client = await this.client(account);
    try {
      return await fn(client);
    } catch (error) {
      if (error instanceof AngelApiError && error.sessionExpired) {
        client.dropSession();
        return fn(await this.client(account));
      }
      throw error;
    }
  }

  /** Forget a failed login so the next call tries again (after vault edits). */
  resetFailures(): void {
    this.failures.clear();
  }

  async logoutAll(): Promise<void> {
    for (const client of this.clients.values()) {
      await client.logout().catch(() => undefined);
    }
    this.clients.clear();
  }
}
