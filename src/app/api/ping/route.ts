export const dynamic = "force-dynamic";

/** Tiny reply for the tunnel keep-warm (src/instrumentation.ts). No data. */
export function GET() {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
