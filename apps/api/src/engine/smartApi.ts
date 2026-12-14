// Angel One SmartAPI client for one client code, following Angel's docs:
// JSON envelope { status, message, errorcode, data }, the X-* headers on every
// call, a JWT after login, and the per-endpoint rate limits (counted per
// client code). Place, modify and cancel share one 9-per-second budget.
import { totpAt } from "../auth/totp";
import type { EngineConfig } from "./config";
import type { AngelCredential } from "./vault";

export class AngelApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
  }
  /** The session is gone and a fresh login is needed. */
  get sessionExpired(): boolean {
    return ["AG8001", "AG8002", "AG8003", "AB1010", "AB1011", "AB8050", "AB8051"].includes(this.code);
  }
}

/** Requests per second Angel allows, by path. */
const RATE_PER_SECOND: Record<string, number> = {
  "/rest/auth/angelbroking/user/v1/loginByPassword": 1,
  "/rest/auth/angelbroking/jwt/v1/generateTokens": 1,
  "/rest/secure/angelbroking/user/v1/getProfile": 3,
  "/rest/secure/angelbroking/user/v1/logout": 1,
  "/rest/secure/angelbroking/user/v1/getRMS": 2,
  "/rest/secure/angelbroking/order/v1/getOrderBook": 1,
  "/rest/secure/angelbroking/order/v1/getTradeBook": 1,
  "/rest/secure/angelbroking/order/v1/getPosition": 1,
  "/rest/secure/angelbroking/order/v1/getLtpData": 10,
  "/rest/secure/angelbroking/order/v1/details": 10,
  "/rest/secure/angelbroking/portfolio/v1/getAllHolding": 1,
  "/rest/secure/angelbroking/margin/v1/batch": 10,
  "/rest/secure/angelbroking/market/v1/quote/": 10,
  "/rest/secure/angelbroking/historical/v1/getCandleData": 3,
  orders: 9,
};
const ORDER_PATHS = new Set([
  "/rest/secure/angelbroking/order/v1/placeOrder",
  "/rest/secure/angelbroking/order/v1/modifyOrder",
  "/rest/secure/angelbroking/order/v1/cancelOrder",
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Spaces calls so each bucket stays under its per-second limit. */
class Throttle {
  private next = new Map<string, number>();
  async wait(bucket: string, perSecond: number): Promise<void> {
    const gap = Math.ceil(1000 / perSecond) + 25;
    const now = Date.now();
    const at = Math.max(now, this.next.get(bucket) ?? 0);
    this.next.set(bucket, at + gap);
    if (at > now) await sleep(at - now);
  }
}

type Row = Record<string, unknown>;

export interface AngelOrderRequest {
  tradingsymbol: string;
  symboltoken: string;
  exchange: string;
  transactiontype: "BUY" | "SELL";
  producttype: string;
  quantity: number;
  price: number;
  ordertag: string;
}

export class AngelClient {
  private jwt = "";
  private refresh = "";
  private feed = "";
  private loggedInAt = 0;
  private readonly throttle = new Throttle();

  constructor(
    private readonly config: EngineConfig,
    private credential: AngelCredential,
  ) {}

  get clientCode(): string {
    return this.credential.clientCode;
  }

  get loginTime(): number {
    return this.loggedInAt;
  }

  /** Swap in fresh keys after the vault is edited. */
  updateCredential(credential: AngelCredential): void {
    this.credential = credential;
  }

  private headers(withAuth: boolean): Record<string, string> {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-UserType": "USER",
      "X-SourceID": "WEB",
      "X-ClientLocalIP": this.config.localIp,
      "X-ClientPublicIP": this.config.staticIp,
      "X-MACAddress": this.config.macAddress,
      "X-PrivateKey": this.credential.apiKey,
    };
    if (withAuth) h.Authorization = `Bearer ${this.jwt}`;
    return h;
  }

  /** One SmartAPI call: throttled per path, JSON envelope checked. */
  async call<T>(method: "GET" | "POST", path: string, body?: unknown, auth = true): Promise<T> {
    const bucketPath = path.startsWith("/rest/secure/angelbroking/order/v1/details/")
      ? "/rest/secure/angelbroking/order/v1/details"
      : path;
    const bucket = ORDER_PATHS.has(path) ? "orders" : bucketPath;
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.throttle.wait(bucket, RATE_PER_SECOND[bucket] ?? 1);
      const res = await fetch(`${this.config.baseUrl}${path}`, {
        method,
        headers: this.headers(auth),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (res.status === 403 && attempt === 0 && /rate|access denied/i.test(text)) {
        await sleep(1100);
        continue;
      }
      let json: { status?: unknown; message?: string; errorcode?: string; data?: unknown };
      try {
        json = JSON.parse(text);
      } catch {
        throw new AngelApiError(`HTTP${res.status}`, `Angel returned an unexpected reply (HTTP ${res.status}).`, res.status);
      }
      const ok = json.status === true || json.status === "true";
      if (!ok) {
        throw new AngelApiError(json.errorcode || `HTTP${res.status}`, json.message || "Angel refused the request.", res.status);
      }
      return json.data as T;
    }
    throw new AngelApiError("RATE_LIMIT", "Angel's rate limit was reached. Try again in a moment.", 403);
  }

  // --- session -------------------------------------------------------------

  async login(): Promise<void> {
    // Avoid a code that is about to expire.
    const msIntoStep = Date.now() % 30_000;
    if (msIntoStep > 27_000) await sleep(30_000 - msIntoStep + 200);
    const data = await this.call<Row>(
      "POST",
      "/rest/auth/angelbroking/user/v1/loginByPassword",
      { clientcode: this.credential.clientCode, password: this.credential.mpin, totp: totpAt(this.credential.totpSeed, Date.now()) },
      false,
    );
    this.jwt = String(data?.jwtToken ?? "");
    this.refresh = String(data?.refreshToken ?? "");
    this.feed = String(data?.feedToken ?? "");
    if (!this.jwt) throw new AngelApiError("NO_TOKEN", "Angel did not return a session token.");
    this.loggedInAt = Date.now();
  }

  get hasSession(): boolean {
    return Boolean(this.jwt);
  }

  /** Headers for Angel's SmartStream WebSocket, or null without a session. */
  streamHeaders(): Record<string, string> | null {
    if (!this.jwt || !this.feed) return null;
    return {
      Authorization: this.jwt.startsWith("Bearer ") ? this.jwt : `Bearer ${this.jwt}`,
      "x-api-key": this.credential.apiKey,
      "x-client-code": this.credential.clientCode,
      "x-feed-token": this.feed,
    };
  }

  async logout(): Promise<void> {
    if (!this.jwt) return;
    try {
      await this.call("POST", "/rest/secure/angelbroking/user/v1/logout", { clientcode: this.credential.clientCode });
    } finally {
      this.jwt = "";
      this.refresh = "";
      this.feed = "";
    }
  }

  dropSession(): void {
    this.jwt = "";
    this.refresh = "";
    this.feed = "";
  }

  // --- reads ---------------------------------------------------------------

  getProfile(): Promise<Row> {
    return this.call<Row>("GET", "/rest/secure/angelbroking/user/v1/getProfile");
  }

  getRms(): Promise<Row> {
    return this.call<Row>("GET", "/rest/secure/angelbroking/user/v1/getRMS");
  }

  async getAllHolding(): Promise<Row[]> {
    const data = await this.call<{ holdings?: Row[] } | null>("GET", "/rest/secure/angelbroking/portfolio/v1/getAllHolding");
    return data?.holdings ?? [];
  }

  async getPositions(): Promise<Row[]> {
    return (await this.call<Row[] | null>("GET", "/rest/secure/angelbroking/order/v1/getPosition")) ?? [];
  }

  async getOrderBook(): Promise<Row[]> {
    return (await this.call<Row[] | null>("GET", "/rest/secure/angelbroking/order/v1/getOrderBook")) ?? [];
  }

  async getTradeBook(): Promise<Row[]> {
    return (await this.call<Row[] | null>("GET", "/rest/secure/angelbroking/order/v1/getTradeBook")) ?? [];
  }

  getOrderDetails(uniqueOrderId: string): Promise<Row> {
    return this.call<Row>("GET", `/rest/secure/angelbroking/order/v1/details/${encodeURIComponent(uniqueOrderId)}`);
  }

  /** Margin Angel needs for one limit order (Margin Calculator API). */
  async marginRequired(o: { exchange: string; token: string; side: "BUY" | "SELL"; productType: string; quantity: number; price: number }): Promise<number> {
    const data = await this.call<Row>("POST", "/rest/secure/angelbroking/margin/v1/batch", {
      positions: [
        { exchange: o.exchange, qty: o.quantity, price: o.price, productType: o.productType, token: o.token, tradeType: o.side, orderType: "LIMIT" },
      ],
    });
    const n = Number(data?.totalMarginRequired);
    return Number.isFinite(n) ? n : NaN;
  }

  // --- orders (limit, day, regular only) ------------------------------------

  async placeLimitOrder(o: AngelOrderRequest): Promise<{ orderId: string; uniqueOrderId: string }> {
    const data = await this.call<Row>("POST", "/rest/secure/angelbroking/order/v1/placeOrder", {
      variety: "NORMAL",
      tradingsymbol: o.tradingsymbol,
      symboltoken: o.symboltoken,
      transactiontype: o.transactiontype,
      exchange: o.exchange,
      ordertype: "LIMIT",
      producttype: o.producttype,
      duration: "DAY",
      price: o.price.toFixed(4).replace(/\.?0+$/, ""),
      squareoff: "0",
      stoploss: "0",
      quantity: String(o.quantity),
      ordertag: o.ordertag,
    });
    return { orderId: String(data?.orderid ?? ""), uniqueOrderId: String(data?.uniqueorderid ?? "") };
  }

  async cancelOrder(orderId: string): Promise<void> {
    await this.call("POST", "/rest/secure/angelbroking/order/v1/cancelOrder", { variety: "NORMAL", orderid: orderId });
  }

  // --- market data ---------------------------------------------------------

  /** Live quotes (FULL mode) for up to 50 instruments, grouped by exchange. */
  async marketQuote(exchangeTokens: Record<string, string[]>): Promise<Row[]> {
    const data = await this.call<{ fetched?: Row[] } | null>("POST", "/rest/secure/angelbroking/market/v1/quote/", {
      mode: "FULL",
      exchangeTokens,
    });
    return data?.fetched ?? [];
  }

  /** Historical candles: [time, open, high, low, close, volume] rows. Dates are "yyyy-MM-dd HH:mm" in India time. */
  async candles(o: { exchange: string; token: string; interval: string; from: string; to: string }): Promise<unknown[][]> {
    const data = await this.call<unknown[][] | null>("POST", "/rest/secure/angelbroking/historical/v1/getCandleData", {
      exchange: o.exchange,
      symboltoken: o.token,
      interval: o.interval,
      fromdate: o.from,
      todate: o.to,
    });
    return data ?? [];
  }
}
