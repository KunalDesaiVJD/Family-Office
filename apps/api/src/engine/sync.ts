// Copies each account's live Angel data into the office database: funds
// (getRMS), holdings (getAllHolding), open positions (getPosition), and the
// status and fills of orders placed through the portal (order and trade books).
import { Prisma, type PrismaClient } from "@prisma/client";
import { mapAngelStatus, rejectionReasonFor, type DbOrderStatus } from "../../../../src/lib/trading/angelRules";
import { type AccountSessions, istMidnight, type LinkedAccount } from "./accounts";
import { log } from "./config";
import { recordStatusChange } from "../../../../src/lib/trading/orderLog";
import { fillKey } from "../importers/store";
import { notifyLive } from "../live/notify";

type Row = Record<string, unknown>;
const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(/\s+/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

export async function syncAccount(db: PrismaClient, sessions: AccountSessions, account: LinkedAccount): Promise<void> {
  const asOf = new Date();
  try {
    await db.brokerAccount.update({ where: { id: account.id }, data: { connectionStatus: "SYNCING" } });

    const rms = await sessions.withClient(account, (c) => c.getRms());
    const holdings = await sessions.withClient(account, (c) => c.getAllHolding());
    const positions = await sessions.withClient(account, (c) => c.getPositions());

    // Holdings: keep one snapshot per account per day (the latest of the day).
    const instrumentIds = new Map<string, string>();
    for (const h of holdings) {
      const symbol = str(h.tradingsymbol);
      if (!symbol || instrumentIds.has(symbol)) continue;
      const inst = await db.instrument.upsert({
        where: { symbol },
        update: { isin: str(h.isin) || undefined, exchange: str(h.exchange) || undefined },
        create: { symbol, name: symbol.replace(/-EQ$/, ""), exchange: str(h.exchange) || null, isin: str(h.isin) || null, externalSource: "angelone", externalId: str(h.symboltoken) || null },
      });
      instrumentIds.set(symbol, inst.id);
    }
    const equityValue = holdings.reduce((sum, h) => sum + num(h.quantity) * num(h.ltp), 0);

    await db.$transaction([
      db.holdingSnapshot.deleteMany({ where: { brokerAccountId: account.id, asOf: { gte: new Date(istMidnight()) } } }),
      db.holdingSnapshot.createMany({
        data: holdings
          .filter((h) => instrumentIds.has(str(h.tradingsymbol)))
          .map((h) => ({
            tenantId: account.tenantId,
            brokerAccountId: account.id,
            instrumentId: instrumentIds.get(str(h.tradingsymbol))!,
            quantity: new Prisma.Decimal(num(h.quantity)),
            avgPrice: new Prisma.Decimal(num(h.averageprice)),
            ltp: new Prisma.Decimal(num(h.ltp)),
            value: new Prisma.Decimal((num(h.quantity) * num(h.ltp)).toFixed(2)),
            dayChangePct: num(h.close) > 0 ? ((num(h.ltp) - num(h.close)) / num(h.close)) * 100 : 0,
            asOf,
            externalSource: "angelone",
            externalId: str(h.symboltoken) || null,
          })),
      }),
      db.positionSnapshot.deleteMany({ where: { brokerAccountId: account.id } }),
      db.positionSnapshot.createMany({
        data: positions
          .filter((p) => num(p.netqty) !== 0 || num(p.pnl) !== 0)
          .map((p) => ({
            tenantId: account.tenantId,
            brokerAccountId: account.id,
            symbol: str(p.tradingsymbol),
            exchange: str(p.exchange),
            productType: str(p.producttype),
            netQty: new Prisma.Decimal(num(p.netqty)),
            avgPrice: new Prisma.Decimal(num(p.avgnetprice || p.netprice)),
            ltp: new Prisma.Decimal(num(p.ltp)),
            pnl: new Prisma.Decimal(num(p.pnl)),
            asOf,
          })),
      }),
      db.brokerAccount.update({
        where: { id: account.id },
        data: {
          cashBalance: new Prisma.Decimal(num(rms.availablecash)),
          netMargin: new Prisma.Decimal(num(rms.net)),
          fundsDetail: rms as Prisma.InputJsonValue,
          equityValue: new Prisma.Decimal(equityValue.toFixed(2)),
          connectionStatus: "CONNECTED",
          lastSyncedAt: asOf,
          syncError: null,
        },
      }),
    ]);

    for (const topic of ["funds", "holdings", "positions"] as const) {
      await notifyLive(db, account.tenantId, topic, [account.id]);
    }
    await syncOrderBook(db, sessions, account);
    await syncTradeBook(db, sessions, account);
    log(`Synced ${account.clientCode}: ${holdings.length} holdings, ${positions.length} positions`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`Sync failed for ${account.clientCode}: ${message}`);
    await db.brokerAccount
      .update({ where: { id: account.id }, data: { connectionStatus: "ERROR", syncError: message } })
      .catch(() => undefined);
  }
}

/**
 * Match Angel's order book to orders placed through the portal (by order tag
 * or order id), update their status, and record their fills as trades.
 */
export async function syncOrderBook(db: PrismaClient, sessions: AccountSessions, account: LinkedAccount): Promise<void> {
  const ours = await db.order.findMany({
    where: {
      brokerAccountId: account.id,
      OR: [{ status: { in: ["SUBMITTING", "PLACED", "PARTIALLY_FILLED"] } }, { updatedAt: { gte: new Date(istMidnight()) } }],
    },
  });
  if (ours.length === 0) return;

  const book = await sessions.withClient(account, (c) => c.getOrderBook());
  const byTag = new Map(book.filter((o) => str(o.ordertag)).map((o) => [str(o.ordertag), o]));
  const byId = new Map(book.map((o) => [str(o.orderid), o]));

  for (const order of ours) {
    const row = (order.orderTag && byTag.get(order.orderTag)) || (order.brokerOrderId && byId.get(order.brokerOrderId));
    if (!row) {
      // Sent, but Angel never recorded it: after two minutes, report it.
      if (order.status === "SUBMITTING" && Date.now() - order.updatedAt.getTime() > 120_000) {
        await recordStatusChange(db, order, "REJECTED", "SYSTEM", {
          statusReason: "Angel did not receive this order. Nothing was placed; submit it again if needed.",
          rejectionReason: "OTHER",
        });
      }
      continue;
    }
    await applyBrokerRow(db, order, row);
  }

  // Fills for our orders.
  const ourIds = new Map(ours.filter((o) => o.brokerOrderId).map((o) => [o.brokerOrderId!, o]));
  if (ourIds.size === 0) return;
  const trades = await sessions.withClient(account, (c) => c.getTradeBook());
  let newTrades = 0;
  for (const t of trades) {
    const order = ourIds.get(str(t.orderid));
    const fillId = str(t.fillid);
    if (!order || !fillId) continue;
    const exists = await db.trade.findFirst({ where: { brokerAccountId: account.id, externalSource: "angelone", externalId: fillId } });
    if (exists) continue;
    const qty = num(t.fillsize);
    const price = num(t.fillprice);
    newTrades++;
    await db.trade.create({
      data: {
        tenantId: order.tenantId,
        orderId: order.id,
        brokerAccountId: account.id,
        instrumentId: order.instrumentId,
        symbol: order.symbol,
        side: order.side,
        quantity: new Prisma.Decimal(qty),
        price: new Prisma.Decimal(price),
        value: new Prisma.Decimal((qty * price).toFixed(2)),
        tradedAt: fillTime(str(t.filltime)),
        externalSource: "angelone",
        externalId: fillId,
      },
    });
  }
  if (newTrades > 0) await notifyLive(db, account.tenantId, "trades", [account.id]);
}

/**
 * Every fill of the day from Angel's trade book, whoever placed the order
 * (portal, Angel's app or a dealer), stored as broker trades. The evening
 * contract note later adds its charges and ISIN to the same rows.
 */
export async function syncTradeBook(db: PrismaClient, sessions: AccountSessions, account: LinkedAccount): Promise<void> {
  const fills = await sessions.withClient(account, (c) => c.getTradeBook());
  if (fills.length === 0) return;
  const today = new Date(istMidnight() + 330 * 60_000).toISOString().slice(0, 10);
  const symbols = [...new Set(fills.map((t) => str(t.tradingsymbol)))];
  const isins = new Map(
    (await db.instrument.findMany({ where: { symbol: { in: symbols } }, select: { symbol: true, isin: true } })).map((i) => [i.symbol, i.isin]),
  );
  for (const t of fills) {
    const fillId = str(t.fillid);
    const exchange = str(t.exchange).toUpperCase();
    if (!fillId) continue;
    const qty = num(t.fillsize);
    const price = num(t.fillprice);
    const fo = /NFO|BFO|MCX|CDS|NCDEX/.test(exchange);
    const product = str(t.producttype).toUpperCase();
    const symbol = str(t.tradingsymbol);
    const key = fillKey(exchange, fo ? "FO" : "CAPITAL", fillId, str(t.orderid));
    const exists = await db.brokerTrade.findUnique({ where: { brokerAccountId_dedupeKey: { brokerAccountId: account.id, dedupeKey: key } }, select: { id: true } });
    if (exists) continue;
    await db.brokerTrade.create({
      data: {
        tenantId: account.tenantId,
        brokerAccountId: account.id,
        source: "SMARTAPI",
        dedupeKey: key,
        tradeDate: new Date(`${today}T00:00:00.000Z`),
        tradeTime: str(t.filltime) || null,
        exchange: exchange.replace(/^NFO$/, "NSE").replace(/^BFO$/, "BSE"),
        segment: fo ? "FUTURES" : "CAPITAL",
        product: fo ? "FNO" : product === "INTRADAY" ? "INTRADAY" : "DELIVERY",
        symbol: symbol.replace(/-EQ$|-BE$/, ""),
        scripName: symbol,
        isin: isins.get(symbol) ?? null,
        side: /^S/i.test(str(t.transactiontype)) ? "SELL" : "BUY",
        quantity: new Prisma.Decimal(qty),
        price: new Prisma.Decimal(price),
        value: new Prisma.Decimal((qty * price).toFixed(2)),
        orderNo: str(t.orderid) || null,
        tradeNo: fillId,
      },
    });
  }
}

/** Angel's trade book gives only "HH:MM:SS" (today, India time). */
function fillTime(hms: string): Date {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})$/.exec(hms);
  if (!m) return new Date();
  return new Date(istMidnight() + ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000);
}

type OrderRow = Awaited<ReturnType<PrismaClient["order"]["findMany"]>>[number];

/** Apply one Angel order-book or order-details row to our order. */
export async function applyBrokerRow(db: PrismaClient, order: OrderRow, row: Row): Promise<void> {
  const filled = num(row.filledshares);
  const total = num(row.quantity) || Number(order.quantity);
  const angelStatus = str(row.orderstatus || row.status);
  const next: DbOrderStatus = mapAngelStatus(angelStatus, filled, total);
  const text = str(row.text);
  const changes = {
    brokerOrderId: str(row.orderid) || order.brokerOrderId,
    brokerUniqueId: str(row.uniqueorderid) || order.brokerUniqueId,
    brokerStatusText: text || angelStatus,
    filledQuantity: new Prisma.Decimal(filled),
    averagePrice: num(row.averageprice) > 0 ? new Prisma.Decimal(num(row.averageprice)) : order.averagePrice,
  };
  if (next !== order.status) {
    await recordStatusChange(db, order, next, "BROKER", {
      ...changes,
      rejectionReason: next === "REJECTED" ? rejectionReasonFor(text) : order.rejectionReason,
      statusReason: next === "REJECTED" ? text || "Rejected by Angel." : order.statusReason,
      placedAt: order.placedAt ?? new Date(),
    });
  } else if (Number(order.filledQuantity) !== filled || order.brokerStatusText !== changes.brokerStatusText) {
    await db.order.update({ where: { id: order.id }, data: changes });
    await notifyLive(db, order.tenantId, "orders", [order.id]);
  }
}
