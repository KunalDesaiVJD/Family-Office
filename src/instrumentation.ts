// Runs once when the portal server starts.
//
// Keep the tunnel warm: on the office PC, the portal asks its own public
// address for /api/ping every minute. The request travels the same path a
// phone's does (Vercel, Tailscale Funnel, back to this PC), so that path is
// never cold when someone opens the portal; a cold path added 3 to 4 seconds
// to the first screen. Off on Vercel (no FWOS_PROXY_SECRET there) and when no
// public host is configured.
const KEEP_WARM_MS = 60_000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.FWOS_PROXY_SECRET || process.env.FWOS_UPSTREAM_ORIGIN) return;
  if (process.env.FWOS_KEEP_WARM === "0") return;
  const host = (process.env.FWOS_PUBLIC_HOSTS ?? "").split(",")[0]?.trim();
  if (!host) return;
  const url = `https://${host}/api/ping`;
  const ping = () => {
    fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
  };
  setTimeout(ping, 5_000);
  setInterval(ping, KEEP_WARM_MS).unref?.();
}
