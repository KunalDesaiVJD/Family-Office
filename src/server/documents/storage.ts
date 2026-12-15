import "server-only";

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Uploaded documents live on the office PC under data\documents, encrypted at
// rest with AES-256-GCM. The key is derived (HKDF-SHA256) from
// AUTH_ENCRYPTION_KEY with its own label, so no new secret is needed and the
// 2FA key itself never encrypts files. File layout: 12-byte IV, 16-byte tag,
// ciphertext.

const LABEL = "fwos-documents-v1";
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function root(): string {
  if (process.env.DOCUMENTS_DIR) return process.env.DOCUMENTS_DIR;
  const base = process.env.FWOS_ROOT ?? (process.platform === "win32" ? "F:\\Family Office" : join(process.cwd(), ".data"));
  return join(base, "data", "documents");
}

function key(): Buffer {
  const raw = process.env.AUTH_ENCRYPTION_KEY;
  if (!raw) throw new Error("AUTH_ENCRYPTION_KEY is not set.");
  return Buffer.from(hkdfSync("sha256", Buffer.from(raw, "base64"), Buffer.alloc(0), LABEL, 32));
}

const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "");

/** Encrypts and stores a file; returns the storage reference saved on the Document row. */
export async function storeDocument(tenantId: string, id: string, data: Buffer): Promise<string> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(`${tenantId}/${id}`));
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  const dir = join(root(), safe(tenantId));
  await mkdir(dir, { recursive: true });
  const ref = `${safe(tenantId)}/${safe(id)}.bin`;
  await writeFile(join(root(), ref), Buffer.concat([iv, cipher.getAuthTag(), body]));
  return ref;
}

/** Reads and decrypts a stored file. Throws if it was altered. */
export async function readDocument(tenantId: string, id: string, ref: string): Promise<Buffer> {
  if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\.bin$/.test(ref)) throw new Error("Bad storage reference.");
  const raw = await readFile(join(root(), ref));
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAAD(Buffer.from(`${tenantId}/${id}`));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}
