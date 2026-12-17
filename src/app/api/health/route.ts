import { getDb, isDatabaseConfigured } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * Health check for the self-healing watchdog on the office PC
 * (deploy/windows/watchdog.ps1). Answers 200 when the portal can reach its
 * database, 503 otherwise. Holds no family data.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (!isDatabaseConfigured()) {
    return Response.json({ status: "ok", database: "not-configured" }, { headers });
  }
  try {
    await Promise.race([
      getDb().$queryRaw`SELECT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 8_000)),
    ]);
    return Response.json({ status: "ok", database: "up" }, { headers });
  } catch {
    return Response.json({ status: "error", database: "down" }, { status: 503, headers });
  }
}
