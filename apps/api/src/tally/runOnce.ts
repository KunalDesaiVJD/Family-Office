// One Tally sync run by hand (the engine runs it every 10 minutes):
//   npm run tally:sync
import { PrismaClient } from "@prisma/client";
import { runTallyJob } from "./tallyJob";

async function main(): Promise<void> {
  const db = new PrismaClient();
  try {
    await runTallyJob(db, (m) => console.log(m));
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
