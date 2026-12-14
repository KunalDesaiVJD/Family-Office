// One-off backfill (the engine also does this on its own every two minutes):
//   npm run import:angel -- ["F:\Family Office\Angel Reports" ...]
import { PrismaClient } from "@prisma/client";
import { importDirs, ReportWatcher } from "./watcher";

async function main(): Promise<void> {
  const db = new PrismaClient();
  const dirs = process.argv.slice(2).length ? process.argv.slice(2) : importDirs();
  try {
    const summary = await new ReportWatcher(db, dirs).scan();
    console.log(JSON.stringify({ dirs, ...summary }, null, 2));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
