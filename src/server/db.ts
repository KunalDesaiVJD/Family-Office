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
    globalForPrisma.prisma = new PrismaClient();
  }
  return globalForPrisma.prisma;
}
