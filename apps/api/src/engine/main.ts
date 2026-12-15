// Family Wealth OS Angel engine. Runs only on the office PC (Task Scheduler,
// "Family Wealth OS Angel Engine"), so every Angel call leaves from the
// office's static IP. The portal never calls Angel; it reads what this engine
// writes to the database and queues orders for it.
//
// Schedule (India time):
//   every second   send approved orders, and cancellations (passing failures
//                  retry for up to a minute)
//   every second   check price alerts against live prices (notify only)
//   every 3 sec    confirm orders whose reply from Angel was lost
//   every 3 sec    track open orders until executed, rejected or cancelled
//   live           ticks from Angel's SmartStream WebSocket for watched, held
//                  and open symbols, pushed to browsers as they arrive (the
//                  quote API is polled every second only if the stream is
//                  down); chart candles on demand
//   every 5 min    sync funds, holdings, positions and fills (08:45 to 23:45)
//   hourly         the same sync outside those hours
//   every 2 min    import new Angel statements dropped in the report folders
//                  (contract notes, ledgers, trade reports, tax P&L)
//   every 30 min   post new Angel trades, DP charges and fund moves to Tally
//                  (config\fwos-tally-sync.json; preview only until mode "post")
//   every 5 sec    Trendlyne research (overview, technicals, news, events)
//                  for stocks open in a stock window; held stocks every 6 h
//   daily          refresh the instrument list
//   23:50          log out of Angel (sessions end at midnight anyway)
import { PrismaClient } from "@prisma/client";
import { AccountSessions, istMinutes } from "./accounts";
import { loadConfig, log } from "./config";
import { instrumentsFresh, refreshInstruments } from "./instruments";
import { MarketFeed } from "./market";
import { OrderWorker } from "./orders";
import { ResearchWorker } from "./research";
import { syncAccount } from "./sync";
import { startTradingTools } from "./tradingTools";
import { importDirs, ReportWatcher } from "../importers/watcher";
import { tallySyncConfigPath, loadConfig as loadTallyConfig, runSync as runTallySync } from "../tally/angelTallySync";
import { existsSync } from "node:fs";

const db = new PrismaClient();
const config = loadConfig();
const sessions = new AccountSessions(db, config);
const worker = new OrderWorker(db, sessions, config);
const reports = new ReportWatcher(db, importDirs());
const market = new MarketFeed(db, sessions);
const research = new ResearchWorker(db);

/** Run a job on an interval, never overlapping itself. */
function every(ms: number, name: string, job: () => Promise<void>): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await job();
    } catch (error) {
      log(`${name} failed: ${error instanceof Error ? error.message : error}`);
    } finally {
      running = false;
    }
  };
  void tick();
  setInterval(tick, ms);
}

/** For frequent jobs: log a repeating failure at most once a minute. */
function quietly(name: string, job: () => Promise<void>): () => Promise<void> {
  let last = { message: "", at: 0 };
  return async () => {
    try {
      await job();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== last.message || Date.now() - last.at > 60_000) {
        log(`${name} failed: ${message}`);
        last = { message, at: Date.now() };
      }
    }
  };
}

let lastSync = 0;
let loggedOutToday = false;

async function syncJob(): Promise<void> {
  const minutes = istMinutes();
  const active = minutes >= 8 * 60 + 45 && minutes <= 23 * 60 + 45;
  if (minutes >= 23 * 60 + 50) {
    if (!loggedOutToday) {
      await sessions.logoutAll();
      loggedOutToday = true;
      log("Logged out of Angel for the night");
    }
    return;
  }
  loggedOutToday = false;
  const gap = active ? 5 * 60_000 : 60 * 60_000;
  if (Date.now() - lastSync < gap) return;
  lastSync = Date.now();
  for (const account of await sessions.linkedAccounts()) {
    await syncAccount(db, sessions, account);
  }
}

async function instrumentJob(): Promise<void> {
  if (!(await instrumentsFresh(db))) await refreshInstruments(db);
}

async function main(): Promise<void> {
  log(`Angel engine starting. Static IP ${config.staticIp}, local ${config.localIp}`);
  await db.$queryRaw`SELECT 1`;
  every(60 * 60_000, "Instrument refresh", instrumentJob);
  every(2 * 60_000, "Report import", async () => {
    await reports.scan();
  });
  every(60_000, "Sync", syncJob);
  every(30 * 60_000, "Tally sync", async () => {
    if (existsSync(tallySyncConfigPath())) await runTallySync(loadTallyConfig(tallySyncConfigPath()));
  });
  every(1_000, "Order sending", async () => {
    await worker.sendQueued();
    await worker.sendCancels();
  });
  every(3_000, "Order tracking", () => worker.trackOpen());
  every(3_000, "Order confirmation", () => worker.confirmUnanswered());
  startTradingTools(db, sessions, every);
  every(1_000, "Live quotes", quietly("Live quotes", () => market.refreshQuotes()));
  every(1_000, "Charts", () => market.refreshCandles());
  every(5_000, "Trendlyne research", quietly("Trendlyne research", () => research.refresh()));
  every(10 * 60_000, "Trendlyne warm-up", () => research.warmHoldings());
}

process.on("SIGINT", () => void sessions.logoutAll().finally(() => process.exit(0)));
process.on("SIGTERM", () => void sessions.logoutAll().finally(() => process.exit(0)));

main().catch((error) => {
  log(`Angel engine stopped: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
