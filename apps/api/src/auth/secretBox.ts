// AES-256-GCM sealing for a portal user's 2FA seed. The 32-byte key is
// injected from the office-server vault at start-up (AUTH_ENCRYPTION_KEY,
// base64) and is never written to disk by this service.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export function parseKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) throw new Error("AUTH_ENCRYPTION_KEY must be 32 bytes (base64).");
  return key;
}

/** Returns v1.ivB64.tagB64.cipherB64 */
export function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

export function open(sealed: string, key: Buffer): string {
  const [version, ivB64, tagB64, encB64] = sealed.split(".");
  if (version !== "v1" || !ivB64 || !tagB64 || !encB64) throw new Error("Unsupported sealed value");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(encB64, "base64")), decipher.final()]).toString("utf8");
}
