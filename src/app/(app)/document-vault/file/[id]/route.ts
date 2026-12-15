import { appendAudit } from "@/lib/auditChain";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { readDocument } from "@/server/documents/storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  heic: "image/heic",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip: "application/zip",
};

/** Decrypts and returns one vault file. ?download=1 saves it instead of previewing. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const db = getDb();
  const doc = await db.document.findFirst({ where: { id, tenantId: session.tenant.id } });
  if (!doc?.storageRef) return new Response("This document has no stored file.", { status: 404 });
  const body = await readDocument(session.tenant.id, doc.id, doc.storageRef);
  await appendAudit(db, { tenantId: session.tenant.id, actor: session.user.email, action: "DOCUMENT_OPENED", entity: `Document · ${doc.id}`, detail: doc.name });
  const ext = doc.name.split(".").pop()?.toLowerCase() ?? "";
  const download = new URL(request.url).searchParams.get("download") === "1";
  const filename = doc.name.replace(/["\\\r\n]/g, "");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
