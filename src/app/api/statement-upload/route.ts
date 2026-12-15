import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { appendAudit } from "@/lib/auditChain";
import {
  clientCodeFromName,
  extensionOf,
  kindFromName,
  memberFolderName,
  systematicName,
  UPLOAD_EXTENSIONS,
  UPLOAD_KIND_LABEL,
  UPLOAD_MAX_BYTES,
  type UploadKind,
} from "@/lib/brokerImport/uploadRules";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db";

// Office staff upload Angel statements here. A file arrives in parts of at
// most a few MB (the Vercel site in front of the office PC limits one
// request's size), is put together in F:\Family Office\temp, checked, and
// filed in the member's folder under Angel Reports, where the office PC's
// importer reads it within two minutes. The importer does the full parse,
// de-duplicates by content and replaces older statements of the same period.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Roles that may upload statements: the family admin and the accounts staff. */
const UPLOAD_ROLES = new Set(["family_admin", "accountant"]);

const root = () => process.env.FWOS_ROOT ?? "F:\\Family Office";
const tempDir = () => path.join(root(), "temp");
const reportsDir = () => path.join(root(), "Angel Reports", "ANGEL");
const partPath = (id: string) => path.join(tempDir(), `fwos-upload-${id}.part`);

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return json({ error: "Sign in first." }, 401);
  if (!UPLOAD_ROLES.has(session.user.role)) return json({ error: "Only the family admin or accounts staff can upload statements." }, 403);
  // A custom header cannot be sent cross-site without a preflight, which is refused.
  if (request.headers.get("x-fwos-upload") !== "1") return json({ error: "Bad request." }, 400);

  const url = new URL(request.url);
  const step = url.searchParams.get("step");
  if (step === "part") return part(request, url);
  if (step === "finish") return finish(request, session.tenant.id, session.user.email);
  return json({ error: "Unknown step." }, 400);
}

/** Append one part to the file being put together. The first part starts a new upload id. */
async function part(request: Request, url: URL): Promise<Response> {
  let id = url.searchParams.get("id") ?? "";
  const index = Number(url.searchParams.get("index") ?? "0");
  if (index === 0) {
    id = randomUUID();
    await dropStaleParts();
  }
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "Bad upload id." }, 400);
  const body = new Uint8Array(await request.arrayBuffer());
  await mkdir(tempDir(), { recursive: true });
  const file = partPath(id);
  if (index === 0) await writeFile(file, body);
  else {
    if (!existsSync(file)) return json({ error: "Upload expired; please try again." }, 409);
    if ((await stat(file)).size + body.length > UPLOAD_MAX_BYTES) {
      await rm(file, { force: true });
      return json({ error: "File is larger than 100 MB." }, 413);
    }
    await appendFile(file, body);
  }
  return json({ id });
}

/** Parts of uploads abandoned more than an hour ago are deleted. */
async function dropStaleParts(): Promise<void> {
  const names = await readdir(tempDir()).catch(() => [] as string[]);
  for (const n of names) {
    if (!/^fwos-upload-[0-9a-f-]{36}\.part$/.test(n)) continue;
    const full = path.join(tempDir(), n);
    const s = await stat(full).catch(() => null);
    if (s && Date.now() - s.mtimeMs > 3_600_000) await rm(full, { force: true });
  }
}

interface FinishBody {
  id: string;
  fileName: string;
  size: number;
  brokerAccountId: string;
  kind?: UploadKind | "";
}

/** Check the assembled file and file it in the member's folder. */
async function finish(request: Request, tenantId: string, actor: string): Promise<Response> {
  const b = (await request.json().catch(() => null)) as FinishBody | null;
  if (!b || !/^[0-9a-f-]{36}$/.test(b.id ?? "")) return json({ error: "Bad request." }, 400);
  const tmp = partPath(b.id);
  const fail = async (error: string, status = 422) => {
    await rm(tmp, { force: true });
    return json({ fileName: b.fileName, outcome: "rejected", error }, status);
  };
  if (!existsSync(tmp)) return json({ fileName: b.fileName, outcome: "rejected", error: "Upload expired; please try again." }, 409);

  const ext = extensionOf(b.fileName ?? "");
  if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) return fail("Only Angel PDF, Excel (.xlsx) or zip files can be uploaded.");
  const data = await readFile(tmp);
  if (data.length !== Number(b.size)) return fail("The file did not arrive completely; please upload it again.");
  if (data.length === 0) return fail("The file is empty.");
  // Real file type, not just the name.
  const magic = data.subarray(0, 4).toString("latin1");
  if (ext === ".pdf" && !magic.startsWith("%PDF")) return fail("This is not a PDF file.");
  if ((ext === ".xlsx" || ext === ".zip") && !magic.startsWith("PK")) return fail(`This is not a ${ext === ".zip" ? "zip" : "Excel"} file.`);

  const db = getDb();
  const account = await db.brokerAccount.findFirst({
    where: { id: b.brokerAccountId, tenantId },
    select: { id: true, clientCode: true, ownerName: true, member: { select: { name: true } } },
  });
  if (!account) return fail("Choose the member's Angel account.");

  const kind = (b.kind || kindFromName(b.fileName)) as UploadKind | null;
  if (!kind || !(kind in UPLOAD_KIND_LABEL)) return fail("Could not tell which Angel report this is. Choose the report type and upload again.");
  const named = clientCodeFromName(b.fileName);
  if (named && named !== account.clientCode.toUpperCase()) {
    return fail(`This file is for Angel account ${named}, not ${account.clientCode}. Choose the right member.`);
  }

  const hash = createHash("sha256").update(data).digest("hex");
  const known = await db.brokerImportFile.findFirst({ where: { tenantId, contentHash: hash, status: { not: "FAILED" } }, select: { fileName: true, createdAt: true } });
  if (known) {
    await rm(tmp, { force: true });
    return json({ fileName: b.fileName, outcome: "duplicate", note: `Already imported as ${known.fileName}.` });
  }

  // The member's folder: the one already holding this client code's files, else a new one.
  const base = reportsDir();
  await mkdir(base, { recursive: true });
  let folder = "";
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const files = await readdir(path.join(base, entry.name)).catch(() => [] as string[]);
    if (files.some((f) => clientCodeFromName(f) === account.clientCode.toUpperCase())) {
      folder = path.join(base, entry.name);
      break;
    }
  }
  if (!folder) folder = path.join(base, memberFolderName(account.member?.name ?? account.ownerName));
  await mkdir(folder, { recursive: true });

  // Same content already in the folder (not imported yet)?
  for (const f of await readdir(folder)) {
    const full = path.join(folder, f);
    const s = await stat(full).catch(() => null);
    if (s?.isFile() && s.size === data.length && createHash("sha256").update(await readFile(full)).digest("hex") === hash) {
      await rm(tmp, { force: true });
      return json({ fileName: b.fileName, outcome: "duplicate", note: `Already in the folder as ${f}; it is being imported.` });
    }
  }

  let name = systematicName(b.fileName, kind, account.clientCode, new Date());
  if (existsSync(path.join(folder, name))) {
    const stem = name.slice(0, name.length - ext.length);
    let n = 2;
    while (existsSync(path.join(folder, `${stem}-${n}${ext}`))) n++;
    name = `${stem}-${n}${ext}`;
  }
  await rename(tmp, path.join(folder, name)).catch(async () => {
    // Different drive: copy then delete the temp file.
    await writeFile(path.join(folder, name), data);
    await rm(tmp, { force: true });
  });
  const needsPassword = (ext === ".pdf" || ext === ".zip") && !["PASSWORD.txt", "password.txt", "Password.txt"].some((p) => existsSync(path.join(folder, p)));

  await appendAudit(db, {
    tenantId,
    actor,
    action: "STATEMENT_UPLOADED",
    entity: `${account.clientCode} · ${UPLOAD_KIND_LABEL[kind]} · ${name}`,
  }).catch(() => undefined);

  return json({
    fileName: b.fileName,
    outcome: "filed",
    savedAs: `${path.basename(folder)}\\${name}`,
    kind,
    note: needsPassword
      ? "Filed. This member's folder has no PASSWORD.txt, so a password-protected Angel PDF cannot be opened until it is added."
      : kind === "HOLDING_REPORT"
        ? "Filed for the record. Holdings are read from the tax P&L statement, so upload that too."
        : "Filed. The office PC imports it within two minutes.",
  });
}
