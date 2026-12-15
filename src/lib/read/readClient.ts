import type { ReaderName, Readers } from "@/server/read/readers";

/**
 * Call a background reader on the office PC with a plain request (see
 * src/app/api/read/route.ts). Unlike a server action, it runs in parallel
 * with other requests and never holds up a click or page change.
 */
export async function read<K extends ReaderName>(
  name: K,
  ...args: Parameters<Readers[K]>
): Promise<Awaited<ReturnType<Readers[K]>>> {
  const res = await fetch("/api/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, args }),
    cache: "no-store",
  });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("application/json")) {
    throw new Error(`Could not load ${name} (${res.status}).`);
  }
  return (await res.json()) as Awaited<ReturnType<Readers[K]>>;
}
