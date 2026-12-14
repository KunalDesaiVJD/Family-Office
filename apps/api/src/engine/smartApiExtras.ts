// SmartAPI calls used by the trading tools (option chain, F&O movers, GTT,
// charges and margin). Each is a thin wrapper over AngelClient.call, which
// throttles per path and checks Angel's { status, message, data } envelope.
// Response fields follow Angel's SmartAPI documentation; values arrive as
// strings or numbers, so callers convert with Number().
import type { AngelClient } from "./smartApi";

type Row = Record<string, unknown>;

const MARKET = "/rest/secure/angelbroking/marketData/v1";
const GTT = "/rest/secure/angelbroking/gtt/v1";

/** FULL quotes (LTP, OHLC, OI, volume, 5-level depth), at most 50 tokens a call. */
export async function quoteFull(client: AngelClient, tokens: { exchange: string; token: string }[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < tokens.length; i += 50) {
    const exchangeTokens: Record<string, string[]> = {};
    for (const t of tokens.slice(i, i + 50)) (exchangeTokens[t.exchange] ??= []).push(t.token);
    const data = await client.call<{ fetched?: Row[] } | null>("POST", "/rest/secure/angelbroking/market/v1/quote/", {
      mode: "FULL",
      exchangeTokens,
    });
    out.push(...(data?.fetched ?? []));
  }
  return out;
}

/** Greeks and implied volatility for every strike of one underlying and expiry ("26DEC2026"). */
export async function optionGreeks(client: AngelClient, name: string, expiry: string): Promise<Row[]> {
  return (await client.call<Row[] | null>("POST", `${MARKET}/optionGreek`, { name, expirydate: expiry })) ?? [];
}

export type GainersLosersType = "PercPriceGainers" | "PercPriceLosers" | "PercOIGainers" | "PercOILosers";
export type OiBuildUpType = "Long Built Up" | "Short Built Up" | "Short Covering" | "Long Unwinding";

export async function gainersLosers(client: AngelClient, datatype: GainersLosersType, expirytype: string): Promise<Row[]> {
  return (await client.call<Row[] | null>("POST", `${MARKET}/gainersLosers`, { datatype, expirytype })) ?? [];
}

export async function oiBuildUp(client: AngelClient, datatype: OiBuildUpType, expirytype: string): Promise<Row[]> {
  return (await client.call<Row[] | null>("POST", `${MARKET}/OIBuildup`, { datatype, expirytype })) ?? [];
}

export async function putCallRatio(client: AngelClient): Promise<Row[]> {
  return (await client.call<Row[] | null>("GET", `${MARKET}/putCallRatio`)) ?? [];
}

/** Margin for up to 50 positions together (hedges reduce it). */
export async function marginBatch(
  client: AngelClient,
  positions: { exchange: string; token: string; side: "BUY" | "SELL"; productType: string; quantity: number; price: number }[],
): Promise<Row> {
  return client.call<Row>("POST", "/rest/secure/angelbroking/margin/v1/batch", {
    positions: positions.slice(0, 50).map((p) => ({
      exchange: p.exchange,
      qty: p.quantity,
      price: p.price,
      productType: p.productType,
      token: p.token,
      tradeType: p.side,
      orderType: "LIMIT",
    })),
  });
}

/** Brokerage, taxes and exchange charges Angel would levy on these orders. */
export async function estimateCharges(
  client: AngelClient,
  orders: { exchange: string; token: string; symbol: string; side: "BUY" | "SELL"; productType: string; quantity: number; price: number }[],
): Promise<Row> {
  return client.call<Row>("POST", "/rest/secure/angelbroking/brokerage/v1/estimateCharges", {
    orders: orders.map((o) => ({
      product_type: o.productType,
      transaction_type: o.side,
      quantity: String(o.quantity),
      price: String(o.price),
      exchange: o.exchange,
      symbol_name: o.symbol,
      token: o.token,
    })),
  });
}

export interface GttCreate {
  tradingsymbol: string;
  symboltoken: string;
  exchange: string;
  transactiontype: "BUY" | "SELL";
  producttype: string;
  price: number;
  qty: number;
  triggerprice: number;
  timeperiod: number;
}

const price = (n: number) => n.toFixed(4).replace(/\.?0+$/, "");

/** Create a GTT rule; returns Angel's rule id. */
export async function gttCreate(client: AngelClient, g: GttCreate): Promise<string> {
  const data = await client.call<Row>("POST", `${GTT}/createRule`, {
    tradingsymbol: g.tradingsymbol,
    symboltoken: g.symboltoken,
    exchange: g.exchange,
    transactiontype: g.transactiontype,
    producttype: g.producttype,
    price: price(g.price),
    qty: String(g.qty),
    triggerprice: price(g.triggerprice),
    disclosedqty: String(g.qty),
    timeperiod: String(g.timeperiod),
  });
  return String(data?.id ?? "");
}

export async function gttCancel(client: AngelClient, id: string, symboltoken: string, exchange: string): Promise<void> {
  await client.call("POST", `${GTT}/cancelRule`, { id, symboltoken, exchange });
}

export async function gttDetails(client: AngelClient, id: string): Promise<Row> {
  return client.call<Row>("POST", `${GTT}/ruleDetails`, { id });
}
