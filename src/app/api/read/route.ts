import { NextResponse, type NextRequest } from "next/server";

import { READERS, type ReaderName } from "@/server/read/readers";

export const dynamic = "force-dynamic";

/**
 * Read-only data that screens refresh in the background (charts, quotes,
 * watchlists, the Trade screen, the option chain).
 *
 * These used to be server actions. Next.js runs server actions one at a time
 * through the same queue as page loads and refreshes, so a screen polling
 * every second or two kept that queue busy: clicks and order buttons waited
 * behind the polls, each of which crosses the tunnel. Plain requests here run
 * in parallel and never block navigation. Each reader checks the session
 * itself, exactly as the server action did.
 */
export async function POST(request: NextRequest) {
  let body: { name?: string; args?: unknown[] };
  try {
    body = (await request.json()) as { name?: string; args?: unknown[] };
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const name = body.name as ReaderName;
  const reader = Object.prototype.hasOwnProperty.call(READERS, name) ? READERS[name] : null;
  if (!reader || !Array.isArray(body.args)) {
    return NextResponse.json({ error: "Unknown reader." }, { status: 400 });
  }
  const result = await (reader as (...a: unknown[]) => Promise<unknown>)(...body.args);
  return NextResponse.json(result ?? null, { headers: { "Cache-Control": "no-store" } });
}
