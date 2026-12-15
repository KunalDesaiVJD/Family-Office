import "server-only";

import { PrismaClient } from "@prisma/client";

// One Prisma client per server instance. On Vercel each serverless instance
// reuses it across requests; in dev the global cache survives hot reloads.
// DATABASE_URL points at the Supabase pooler (see DATABASE.md).

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

export function getDb(): PrismaClient {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not set. Connect the Supabase database first.");
  }
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = createClient();
  }
  return globalForPrisma.prisma;
}

// Slow-query log for the portal log file. Any query slower than
// FWOS_SLOW_QUERY_MS (default 300 ms) is printed with its duration, so slow
// screens can be traced to the query behind them. FWOS_QUERY_LOG=1 prints all.
function createClient(): PrismaClient {
  const client = new PrismaClient({
    log: [
      { emit: "event", level: "query" },
      { emit: "stdout", level: "error" },
    ],
  });
  const all = process.env.FWOS_QUERY_LOG === "1";
  const slowMs = Number(process.env.FWOS_SLOW_QUERY_MS ?? 300);
  client.$on("query", (e) => {
    if (all || e.duration >= slowMs) {
      console.log(`[db] ${e.duration} ms ${e.query.replace(/\s+/g, " ").slice(0, 400)}`);
    }
  });
  return client;
}
