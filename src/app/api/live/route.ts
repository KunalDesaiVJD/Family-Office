import type { LiveMessage } from "@api/live/notify";
import { getSession } from "@/server/auth/session";
import { getLiveBus } from "@/server/live/bus";

// Server-sent events: one long-lived connection per open portal tab, carrying
// "something changed" signals for the signed-in user's tenant only.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_MS = 20_000;

export async function GET(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const tenantId = session.tenant.id;
  const encoder = new TextEncoder();

  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      // Retry hint for the browser, then an opening comment so proxies flush.
      send(`retry: 3000\n: connected\n\n`);
      const unsubscribe = getLiveBus().subscribe((m: LiveMessage) => {
        // "*" = the listener (re)connected: tell screens to catch up.
        if (m.tenantId !== tenantId && m.tenantId !== "*") return;
        send(`data: ${JSON.stringify({ topic: m.topic, ids: m.ids, q: m.q, at: m.at })}\n\n`);
      });
      const beat = setInterval(() => send(`: ping\n\n`), HEARTBEAT_MS);
      cleanup = () => {
        clearInterval(beat);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Stop Next's gzip and any proxy from buffering the stream.
      "Content-Encoding": "none",
      "X-Accel-Buffering": "no",
    },
  });
}
