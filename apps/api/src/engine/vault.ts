// Reads Angel login keys from the office PC's encrypted vault.
//
// secrets\angel-vault.json holds one AES-256-GCM sealed entry per Angel
// client code. The 32-byte vault key is itself sealed with Windows DPAPI
// (LocalMachine scope) in secrets\angel-vault-master.key, so it only opens on
// this PC. The secrets folder is limited to Administrators and SYSTEM, and the
// keys are written only by deploy\windows\angel-vault.ps1.
//
// Decrypted keys stay in this process's memory and are never logged, stored
// in the database or sent anywhere except Angel's login API.
import { execFileSync } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EngineConfig } from "./config";

export interface AngelCredential {
  clientCode: string;
  apiKey: string;
  mpin: string;
  totpSeed: string;
}

interface SealedEntry {
  nonce: string;
  tag: string;
  data: string;
}

interface VaultFile {
  version: 1;
  accounts: Record<string, SealedEntry>;
}

export const VAULT_FILE = "angel-vault.json";
export const VAULT_KEY_FILE = "angel-vault-master.key";

function vaultKey(config: EngineConfig): Buffer {
  if (config.devVaultKey) return Buffer.from(config.devVaultKey, "base64");
  const keyPath = join(config.secretsDir, VAULT_KEY_FILE).replace(/'/g, "''");
  const script = [
    "Add-Type -AssemblyName System.Security.Cryptography.ProtectedData -ErrorAction SilentlyContinue",
    `$b = [IO.File]::ReadAllBytes('${keyPath}')`,
    "$k = [Security.Cryptography.ProtectedData]::Unprotect($b, $null, [Security.Cryptography.DataProtectionScope]::LocalMachine)",
    "[Convert]::ToBase64String($k)",
  ].join("; ");
  const out = execFileSync(process.env.FWOS_PWSH || "pwsh.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
  const key = Buffer.from(out.trim(), "base64");
  if (key.length !== 32) throw new Error("The Angel vault key could not be opened on this PC.");
  return key;
}

export function openEntry(key: Buffer, entry: SealedEntry): Omit<AngelCredential, "clientCode"> {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(entry.nonce, "base64"));
  decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(entry.data, "base64")), decipher.final()]);
  const parsed = JSON.parse(plain.toString("utf8")) as Record<string, string>;
  return { apiKey: parsed.apiKey ?? "", mpin: parsed.mpin ?? "", totpSeed: (parsed.totpSeed ?? "").replace(/\s+/g, "").toUpperCase() };
}

/** All Angel credentials in the vault, keyed by client code. */
export function readVault(config: EngineConfig): Map<string, AngelCredential> {
  const file = JSON.parse(readFileSync(join(config.secretsDir, VAULT_FILE), "utf8")) as VaultFile;
  const key = vaultKey(config);
  const result = new Map<string, AngelCredential>();
  for (const [clientCode, entry] of Object.entries(file.accounts ?? {})) {
    result.set(clientCode.toUpperCase(), { clientCode: clientCode.toUpperCase(), ...openEntry(key, entry) });
  }
  key.fill(0);
  return result;
}
