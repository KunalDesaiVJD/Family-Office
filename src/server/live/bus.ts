import "server-only";

import { EventEmitter } from "node:events";
import { Client } from "pg";

import { LIVE_CHANNEL, isLiveMessage, type LiveMessage } from "@api/live/notify";

// One LISTEN connection per portal process, shared by every open browser.
// Reconnects by itself if Postgres restarts.

const globalForBus = globalThis as unknown as { fwosLiveBus?: LiveBus };

class LiveBus extends EventEmitter {
  private client: Client | null = null;
  private connecting = false;
  private retryMs = 1_000;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  ensure(): void {
    if (this.client || this.connecting || !process.env.DATABASE_URL) return;
    this.connecting = true;
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    const fail = () => {
      if (this.client === client) this.client = null;
      client.removeAllListeners();
      client.end().catch(() => undefined);
      const wait = this.retryMs;
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
      if (this.listenerCount("message") > 0) setTimeout(() => this.ensure(), wait).unref?.();
    };
    client.on("error", fail);
    client.on("end", fail);
    client.on("notification", (n) => {
      if (n.channel !== LIVE_CHANNEL || !n.payload) return;
      try {
        const msg: unknown = JSON.parse(n.payload);
        if (isLiveMessage(msg)) this.emit("message", msg);
      } catch {
        // ignore malformed payloads
      }
    });
    client
      .connect()
      .then(() => client.query(`LISTEN ${LIVE_CHANNEL}`))
      .then(() => {
        this.client = client;
        this.retryMs = 1_000;
        this.emit("message", { tenantId: "*", topic: "resync", at: Date.now() } satisfies LiveMessage);
      })
      .catch(fail)
      .finally(() => {
        this.connecting = false;
      });
  }

  subscribe(fn: (m: LiveMessage) => void): () => void {
    this.on("message", fn);
    this.ensure();
    return () => this.off("message", fn);
  }
}

export function getLiveBus(): LiveBus {
  if (!globalForBus.fwosLiveBus) globalForBus.fwosLiveBus = new LiveBus();
  return globalForBus.fwosLiveBus;
}
