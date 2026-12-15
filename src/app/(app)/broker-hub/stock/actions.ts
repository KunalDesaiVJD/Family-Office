"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { PRODUCT_TYPES } from "@/lib/trading/angelRules";
import { requireSession } from "@/server/auth/session";
import { getQuote, type QuoteView } from "@/server/data/market";
import { getDb } from "@/server/db";
import { sendBasketLegs } from "@/server/trading/sendLegs";

/** Latest price; also asks the office PC to keep quoting this share while the screen is open. */
export async function stockQuote(exchange: string, token: string, symbol: string, name: string): Promise<QuoteView> {
  await requireSession();
  const now = new Date();
  await getDb().candleSeries.upsert({
    where: { exchange_token_interval: { exchange, token, interval: "ONE_DAY" } },
    update: { requestedAt: now },
    create: { exchange, token, interval: "ONE_DAY", requestedAt: now },
  });
  return getQuote(exchange, token, symbol, name);
}

export interface MultiOrderInput {
  exchange: string;
  token: string;
  side: "BUY" | "SELL";
  productType: string;
  price: number;
  legs: { brokerAccountId: string; quantity: number }[];
  /** Screen the order came from, for the basket name and audit note. */
  source?: "Stock view" | "Family Members";
}

export interface MultiOrderResult {
  ok?: string;
  error?: string;
}

/**
 * One buy or sell sent to several family accounts at once. Recorded as a
 * basket (so it is audited as one action) and each account's order passes
 * the kill switch, permission and approval rules on its own.
 */
export async function placeMultiAccountOrder(input: MultiOrderInput): Promise<MultiOrderResult> {
  const { user, tenant } = await requireSession();
  const db = getDb();
  const legs = input.legs.filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
  if (legs.length === 0) return { error: "Tick at least one account and give it a quantity." };
  if (legs.length > 25) return { error: "Up to 25 accounts at a time." };
  if (!(input.price > 0)) return { error: "Enter a limit price." };
  const instrument = await db.brokerInstrument.findFirst({ where: { exchange: input.exchange, token: input.token } });
  if (!instrument) return { error: "Share not found in Angel's instrument list." };
  const productType = PRODUCT_TYPES.EQUITY_CASH.includes(input.productType) ? input.productType : "DELIVERY";
  const accounts = await db.brokerAccount.findMany({ where: { tenantId: tenant.id, id: { in: legs.map((l) => l.brokerAccountId) } }, select: { id: true } });
  if (accounts.length !== new Set(legs.map((l) => l.brokerAccountId)).size) return { error: "One of the accounts was not found." };

  const side = input.side === "BUY" ? "BUY" : "SELL";
  const from = input.source === "Family Members" ? "Family Members" : "Stock view";
  const basket = await db.basket.create({
    data: {
      tenantId: tenant.id,
      name: `${from}: ${side === "BUY" ? "buy" : "sell"} ${instrument.symbol} in ${legs.length} account${legs.length > 1 ? "s" : ""}`,
      status: "SUBMITTED",
      submittedAt: new Date(),
      createdById: user.id,
      legs: {
        create: legs.map((l, i) => ({
          brokerAccountId: l.brokerAccountId,
          exchange: instrument.exchange,
          symbolToken: instrument.token,
          symbol: instrument.symbol,
          side,
          productType,
          quantity: new Prisma.Decimal(l.quantity),
          limitPrice: new Prisma.Decimal(input.price),
          position: i,
        })),
      },
    },
  });
  const { queued, waiting, failures } = await sendBasketLegs({ tenantId: tenant.id, user }, basket.id, `${from}, ${legs.length > 1 ? "several accounts at once" : "one account"}. `);
  revalidatePath("/broker-hub/stock");
  revalidatePath("/broker-hub/trade");
  revalidatePath("/family");
  const summary = `${queued} order${queued === 1 ? "" : "s"} sent to the office PC for Angel, ${waiting} awaiting approval.`;
  return failures.length ? { error: `${summary} Not accepted: ${failures.join(" · ")}` } : { ok: summary };
}
