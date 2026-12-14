// Settings for the Angel engine on the office PC. Secrets are never read from
// the environment: the Angel keys come only from the encrypted vault.
import { networkInterfaces } from "node:os";
import { join } from "node:path";

export interface EngineConfig {
  baseUrl: string;
  secretsDir: string;
  staticIp: string;
  localIp: string;
  macAddress: string;
  /** Development only: skip DPAPI and use this base64 vault key. */
  devVaultKey?: string;
}

function primaryInterface(): { ip: string; mac: string } {
  for (const list of Object.values(networkInterfaces())) {
    for (const nic of list ?? []) {
      if (nic.family === "IPv4" && !nic.internal && nic.mac !== "00:00:00:00:00:00") {
        return { ip: nic.address, mac: nic.mac };
      }
    }
  }
  return { ip: "127.0.0.1", mac: "00:00:00:00:00:00" };
}

export function loadConfig(): EngineConfig {
  const nic = primaryInterface();
  const staticIp = (process.env.FWOS_STATIC_IP ?? "").trim();
  if (!staticIp) throw new Error("FWOS_STATIC_IP is not set (the office line's public IP registered with Angel).");
  return {
    baseUrl: (process.env.ANGEL_API_BASE_URL ?? "https://apiconnect.angelone.in").replace(/\/$/, ""),
    secretsDir: process.env.FWOS_SECRETS_DIR ?? join("F:", "Family Office", "secrets"),
    staticIp,
    localIp: nic.ip,
    macAddress: nic.mac,
    devVaultKey: process.env.FWOS_DEV_VAULT_KEY || undefined,
  };
}

export function log(message: string): void {
  console.log(`${new Date().toISOString()} ${message}`);
}
