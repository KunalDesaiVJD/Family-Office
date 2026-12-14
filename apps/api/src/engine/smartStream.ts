// Live ticks from Angel's SmartStream WebSocket. One connection from the
// office PC (Angel's market data is the same for every family account, so
// one logged-in session is enough). Subscribes in Snap Quote mode, which
// carries price, OHLC, volume, totals, circuits and the best five bids and
// offers, and keeps the subscription in step with what screens are watching.
import WebSocket from "ws";
import {
  parseStreamPacket,
  STREAM_MAX_TOKENS,
  STREAM_URL,
  subscribeRequest,
  type StreamTick,
} from "../../../../src/lib/market/smartStream";
import { quoteKey } from "../../../../src/lib/market/marketData";
import { log } from "./config";

interface Key {
  exchange: string;
  token: string;
}

const HEARTBEAT_MS = 25_000;

export class SmartStream {
  private ws: WebSocket | null = null;
  private subscribed = new Map<string, Key>();
  private wanted = new Map<string, Key>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private retryMs = 1_000;
  private reconnectAt = 0;
  private lastMessageAt = 0;
  private openedAt = 0;
  private authFailed = false;

  constructor(
    /** Stream headers from a logged-in session; fresh = log in again first. */
    private readonly headers: (fresh: boolean) => Promise<Record<string, string> | null>,
    private readonly onTick: (tick: StreamTick) => void,
  ) {}

  /** Connected and receiving (or just connected). */
  get healthy(): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    return Date.now() - Math.max(this.lastMessageAt, this.openedAt) < 60_000;
  }

  /** Last time a tick arrived, epoch ms (0 if none yet). */
  get lastTickAt(): number {
    return this.lastMessageAt;
  }

  /** Set what should be streamed. Connects if needed and (un)subscribes the difference. */
  async watch(keys: readonly Key[]): Promise<void> {
    this.wanted = new Map(keys.slice(0, STREAM_MAX_TOKENS).map((k) => [quoteKey(k.exchange, k.token), k]));
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      if (Date.now() >= this.reconnectAt) await this.connect();
      return;
    }
    if (this.ws.readyState === WebSocket.OPEN) this.sync();
  }

  private sync(): void {
    const add = [...this.wanted].filter(([k]) => !this.subscribed.has(k)).map(([, v]) => v);
    const drop = [...this.subscribed].filter(([k]) => !this.wanted.has(k)).map(([, v]) => v);
    if (drop.length) this.send(subscribeRequest(0, drop));
    if (add.length) this.send(subscribeRequest(1, add));
    for (const d of drop) this.subscribed.delete(quoteKey(d.exchange, d.token));
    for (const a of add) this.subscribed.set(quoteKey(a.exchange, a.token), a);
  }

  private send(msg: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private async connect(): Promise<void> {
    const headers = await this.headers(this.authFailed);
    this.authFailed = false;
    if (!headers) {
      this.reconnectAt = Date.now() + 30_000;
      return;
    }
    this.subscribed.clear();
    const ws = new WebSocket(STREAM_URL, { headers, handshakeTimeout: 15_000 });
    this.ws = ws;
    ws.binaryType = "nodebuffer";
    ws.on("open", () => {
      this.openedAt = Date.now();
      this.retryMs = 1_000;
      log(`Live stream connected to Angel (${this.wanted.size} instruments)`);
      this.sync();
      this.heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, HEARTBEAT_MS);
    });
    ws.on("message", (data, isBinary) => {
      this.lastMessageAt = Date.now();
      if (!isBinary) {
        const text = data.toString();
        if (text !== "pong") log(`Live stream: ${text.slice(0, 200)}`);
        return;
      }
      const tick = parseStreamPacket(data as Buffer);
      if (tick) this.onTick(tick);
    });
    ws.on("unexpected-response", (_req, res) => {
      const reason = res.headers["x-error-message"] ?? res.statusMessage ?? "";
      log(`Live stream refused by Angel: HTTP ${res.statusCode} ${reason}`);
      if (res.statusCode === 401 || res.statusCode === 403) this.authFailed = true;
    });
    ws.on("error", (error) => {
      log(`Live stream error: ${error.message}`);
    });
    ws.on("close", () => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = null;
      if (this.ws === ws) this.ws = null;
      this.subscribed.clear();
      // Back off: 1 s, 2 s, 4 s ... up to 60 s.
      this.reconnectAt = Date.now() + this.retryMs;
      this.retryMs = Math.min(this.retryMs * 2, 60_000);
    });
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }
}
