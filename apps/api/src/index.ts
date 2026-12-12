// Entry point: load config (and vault secrets on the office server), build the
// connector + server, start listening.

import { loadEnv } from "./config/env";
import { loadVaultSecrets } from "./config/vault";
import { AngelOneConnector } from "./connectors/angelOne";
import { createServer } from "./server";
import { logger } from "./lib/logger";

async function main(): Promise<void> {
  const env = loadEnv();
  const secrets = await loadVaultSecrets();
  if (secrets.authEncryptionKey) env.authEncryptionKey = secrets.authEncryptionKey;

  const connector = new AngelOneConnector(env.angel);
  const app = createServer(env, connector);
  app.listen(env.port, () => {
    logger.info("server.listening", { port: env.port, vault: Boolean(process.env.VAULT_ADDR) });
  });
}

main().catch((err: unknown) => {
  logger.error("server.start_failed", { message: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
