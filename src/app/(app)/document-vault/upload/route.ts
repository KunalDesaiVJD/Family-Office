import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import { appendAudit } from "@/lib/auditChain";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { MAX_UPLOAD_BYTES, storeDocument } from "@/server/documents/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CATEGORIES = new Set([
  "ANGEL_CONTRACT_NOTE",
  "ANGEL_LEDGER",
  "ANGEL_TRADE_REPORT",
  "INSURANCE_POLICY",
  "TALLY_EXPORT",
  "TAX_REPORT",
  "OTHER",
]);
const TYPES = /\.(pdf|png|jpe?g|heic|webp|xlsx?|csv|docx?|zip)$/i;

/** Same-site check: the form must come from this portal (directly or via the Vercel site). */
function sameSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = new URL(origin).host;
  const allowed = new Set(
    [request.headers.get("x-forwarded-host"), request.headers.get("host"), ...(process.env.FWOS_PUBLIC_HOSTS ?? "").split(",")]
      .map((h) => h?.trim())
      .filter(Boolean) as string[],
  );
  return allowed.has(host);
}

/** Uploads one file into the Document Vault, encrypted on the office PC. */
export async function POST(request: Request): Promise<Response> {
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!sameSite(request)) return Response.json({ error: "Upload from the portal itself." }, { status: 403 });

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return Response.json({ error: "Choose a file." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ error: "Files up to 4 MB only." }, { status: 400 });
  if (!TYPES.test(file.name)) return Response.json({ error: "Use a PDF, photo, Excel, Word, CSV or zip file." }, { status: 400 });
  const category = String(form.get("category") ?? "OTHER");
  const owner = String(form.get("owner") ?? "").trim().slice(0, 120) || null;
  const title = String(form.get("name") ?? "").trim().slice(0, 160);
  const ext = file.name.match(TYPES)?.[0] ?? "";
  const name = title ? (title.toLowerCase().endsWith(ext.toLowerCase()) ? title : `${title}${ext}`) : file.name.slice(0, 160);

  const { tenant, user } = session;
  const id = randomUUID().replace(/-/g, "");
  const ref = await storeDocument(tenant.id, id, Buffer.from(await file.arrayBuffer()));
  const db = getDb();
  await db.document.create({
    data: {
      id,
      tenantId: tenant.id,
      name,
      category: (CATEGORIES.has(category) ? category : "OTHER") as never,
      ownerName: owner,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      status: "VERIFIED",
      storageRef: ref,
      uploadedAt: new Date(),
      externalSource: "upload",
    },
  });
  await appendAudit(db, { tenantId: tenant.id, actor: user.email, action: "DOCUMENT_UPLOADED", entity: `Document · ${id}`, detail: name });
  revalidatePath("/document-vault");
  return Response.json({ ok: true, id });
}
