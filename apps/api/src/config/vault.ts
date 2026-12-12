// Loads server secrets from the office-server vault (HashiCorp Vault, KV v2)
// at start-up. Secrets are held in memory only: never written to disk, logged
// or returned by any endpoint.
//
// VAULT_ADDR        e.g. http://vault:8200 (internal Docker network only)
// VAULT_TOKEN_FILE  path to a read-only token mounted as a Docker secret

import { readFileSync } from "node:fs";

export interface VaultSecrets {
  authEncryptionKey?: string;
}

export async function loadVaultSecrets(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<VaultSecrets> {
  const addr = env.VAULT_ADDR;
  const tokenFile = env.VAULT_TOKEN_FILE;
  if (!addr || !tokenFile) return {};

  const token = readFileSync(tokenFile, "utf8").trim();
  const res = await fetchImpl(`${addr.replace(/\/$/, "")}/v1/secret/data/portal`, {
    headers: { "X-Vault-Token": token },
  });
  if (res.status === 503) {
    throw new Error("Vault is sealed. Run start.ps1 on the server to unlock it.");
  }
  if (!res.ok) {
    throw new Error(`Vault read failed with status ${res.status}.`);
  }
  const body = (await res.json()) as { data?: { data?: Record<string, string> } };
  return { authEncryptionKey: body.data?.data?.auth_encryption_key };
}
