"use server";

import type { OptionChainParams, OptionChainResult } from "@/lib/trading/engineRequests";
import {
  buildChain,
  parseGreeks,
  parseQuotes,
  summariseChain,
  type ChainRow,
  type ChainSummary,
} from "@/lib/trading/optionChain";
import { requireSession } from "@/server/auth/session";
import { findUnderlyingQuoteToken, listContracts, listExpiries } from "@/server/data/tradingTools";
import { askEngine } from "@/server/trading/askEngine";

export async function fetchExpiries(name: string, exchange: string): Promise<string[]> {
  await requireSession();
  return listExpiries(name, exchange);
}

export type ChainAnswer =
  | { ok: true; rows: ChainRow[]; summary: ChainSummary; spot: number; spotChangePct: number; fetchedAt: string; lotSize: number }
  | { ok: false; error: string };

/** Ask the office PC for live prices and Greeks, then build the chain. */
export async function fetchOptionChain(name: string, exchange: string, expiry: string, width: number): Promise<ChainAnswer> {
  const { user, tenant } = await requireSession();
  const contracts = await listContracts(name, exchange, expiry);
  if (contracts.length === 0) return { ok: false, error: "No option contracts found for this name and expiry." };
  const params: OptionChainParams = {
    name,
    expiry,
    width,
    underlying: await findUnderlyingQuoteToken(name, exchange),
    contracts: contracts.map((c) => ({ exchange: c.exchange, token: c.token, strike: c.strike, type: c.type })),
  };
  const answer = await askEngine<OptionChainResult>({ tenantId: tenant.id, userId: user.id, kind: "OPTION_CHAIN", params });
  if (!answer.ok) return answer;
  const quotes = parseQuotes(answer.result.quotes);
  const quoted = new Set(quotes.map((q) => q.token));
  const shown = contracts.filter((c) => quoted.has(c.token));
  const rows = buildChain(shown, quotes, parseGreeks(answer.result.greeks));
  return {
    ok: true,
    rows,
    summary: summariseChain(rows, answer.result.spot),
    spot: answer.result.spot,
    spotChangePct: answer.result.spotChangePct,
    fetchedAt: answer.result.fetchedAt,
    lotSize: contracts[0]?.lotSize ?? 1,
  };
}
