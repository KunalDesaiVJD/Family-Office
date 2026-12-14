// Angel's instrument master (about 1.5 lakh symbols), loaded once a day so the
// portal's order ticket can look up symbols, tokens, lot sizes and tick sizes.
import type { PrismaClient } from "@prisma/client";
import { ANGEL_EXCHANGES, tickSizeInRupees } from "../../../../src/lib/trading/angelRules";
import { istMidnight } from "./accounts";
import { log } from "./config";

// The env override exists only for testing against a stand-in server.
const SCRIP_MASTER_URL =
  process.env.ANGEL_SCRIP_MASTER_URL ?? "https://margincalculator.angelone.in/OpenAPI_File/files/OpenAPIScripMaster.json";

interface ScripRow {
  token?: string;
  symbol?: string;
  name?: string;
  expiry?: string;
  strike?: string;
  lotsize?: string;
  instrumenttype?: string;
  exch_seg?: string;
  tick_size?: string;
}

/** Whether today's list is already loaded. */
export async function instrumentsFresh(db: PrismaClient): Promise<boolean> {
  const latest = await db.brokerInstrument.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } });
  return Boolean(latest && latest.updatedAt.getTime() >= istMidnight());
}

export async function refreshInstruments(db: PrismaClient): Promise<void> {
  log("Downloading Angel's instrument list");
  const res = await fetch(SCRIP_MASTER_URL, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`Instrument list download failed (HTTP ${res.status}).`);
  const rows = (await res.json()) as ScripRow[];
  const exchanges = new Set<string>(ANGEL_EXCHANGES);
  const data = rows
    .filter((r) => r.token && r.symbol && r.exch_seg && exchanges.has(r.exch_seg))
    .map((r) => {
      const strike = Number(r.strike);
      return {
        broker: "angelone",
        exchange: r.exch_seg!,
        token: String(r.token),
        symbol: String(r.symbol),
        name: String(r.name ?? r.symbol),
        instrumentType: String(r.instrumenttype ?? ""),
        expiry: r.expiry ? String(r.expiry) : null,
        // Angel gives option strikes in paise.
        strike: Number.isFinite(strike) && strike > 0 ? strike / 100 : null,
        lotSize: Math.max(1, Math.round(Number(r.lotsize) || 1)),
        tickSize: tickSizeInRupees(Number(r.tick_size)),
      };
    });
  if (data.length < 1000) throw new Error(`Instrument list looks incomplete (${data.length} rows); kept yesterday's.`);
  await db.$transaction(
    async (tx) => {
      await tx.brokerInstrument.deleteMany({ where: { broker: "angelone" } });
      for (let i = 0; i < data.length; i += 5000) {
        await tx.brokerInstrument.createMany({ data: data.slice(i, i + 5000), skipDuplicates: true });
      }
    },
    { timeout: 300_000 },
  );
  log(`Instrument list loaded: ${data.length} symbols`);
}
