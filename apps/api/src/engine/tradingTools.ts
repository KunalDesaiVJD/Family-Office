// Jobs for the trading tools: portal questions (option chain, movers,
// estimates) every half second, and the GTT worker every second.
import type { PrismaClient } from "@prisma/client";
import type { AccountSessions } from "./accounts";
import { GttWorker } from "./gtt";
import { RequestWorker } from "./requests";

type Every = (ms: number, name: string, job: () => Promise<void>) => void;

export function startTradingTools(db: PrismaClient, sessions: AccountSessions, every: Every): void {
  const requests = new RequestWorker(db, sessions);
  const gtt = new GttWorker(db, sessions);
  every(500, "Portal requests", () => requests.poll());
  every(6 * 60 * 60_000, "Request purge", () => requests.purge());
  every(1_000, "GTT", async () => {
    await gtt.sendQueued();
    await gtt.sendCancels();
    await gtt.track();
  });
}
