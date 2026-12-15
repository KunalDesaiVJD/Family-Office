"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Badge, Button, Card, type BadgeTone } from "@/components/ui";
import { Icon } from "@/components/icons";
import { clientCodeFromName, kindFromName, UPLOAD_KIND_LABEL, type UploadKind } from "@/lib/brokerImport/uploadRules";

export interface UploadAccountOption {
  id: string;
  label: string;
  clientCode: string;
}

interface Result {
  key: string;
  fileName: string;
  outcome: "uploading" | "filed" | "duplicate" | "rejected";
  progress: number;
  note: string;
}

/** Parts small enough for the Vercel site in front of the office PC. */
const PART = 3 * 1024 * 1024;
const HEADERS = { "x-fwos-upload": "1" };

const outcomeMeta: Record<Result["outcome"], { tone: BadgeTone; label: string }> = {
  uploading: { tone: "info", label: "Uploading" },
  filed: { tone: "success", label: "Filed" },
  duplicate: { tone: "neutral", label: "Already imported" },
  rejected: { tone: "danger", label: "Rejected" },
};

async function uploadOne(file: File, accountId: string, kind: string, onProgress: (p: number) => void) {
  let id = "";
  const parts = Math.max(1, Math.ceil(file.size / PART));
  for (let i = 0; i < parts; i++) {
    const chunk = file.slice(i * PART, Math.min(file.size, (i + 1) * PART));
    const res = await fetch(`/api/statement-upload?step=part&index=${i}${id ? `&id=${id}` : ""}`, { method: "POST", headers: HEADERS, body: chunk });
    const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!res.ok || !body.id) throw new Error(body.error ?? `Upload failed (${res.status}).`);
    id = body.id;
    onProgress((i + 1) / parts);
  }
  const res = await fetch(`/api/statement-upload?step=finish`, {
    method: "POST",
    headers: { ...HEADERS, "content-type": "application/json" },
    body: JSON.stringify({ id, fileName: file.name, size: file.size, brokerAccountId: accountId, kind }),
  });
  const body = (await res.json().catch(() => ({}))) as { outcome?: Result["outcome"]; error?: string; note?: string; savedAs?: string };
  return {
    outcome: body.outcome ?? "rejected",
    note: body.error ?? [body.note, body.savedAs ? `Saved as ${body.savedAs}.` : ""].filter(Boolean).join(" "),
  };
}

/**
 * Staff upload of Angel statements: pick the member's account, drop the
 * files (contract note zips, ledger, tax P&L, trade or holding report). Each
 * file is checked (type, account, already imported) and filed in the
 * member's folder; the office PC imports it within two minutes.
 */
export function StatementUploadPanel({ accounts }: { accounts: UploadAccountOption[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [accountId, setAccountId] = useState("");
  const [kind, setKind] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const select = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink dark:bg-transparent";

  const start = async (files: File[]) => {
    if (!files.length || busy) return;
    const stamp = Date.now();
    const rows: Result[] = files.map((f, i) => ({ key: `${stamp}-${i}`, fileName: f.name, outcome: "uploading", progress: 0, note: "" }));
    setResults((r) => [...rows, ...r]);
    setBusy(true);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const key = rows[i].key;
      const set = (patch: Partial<Result>) => setResults((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
      // The member: chosen, or found from the client code in Angel's file name.
      const code = clientCodeFromName(f.name);
      const account = accountId || accounts.find((a) => a.clientCode.toUpperCase() === code)?.id || "";
      if (!account) {
        set({ outcome: "rejected", note: "Choose the member's Angel account (the file name does not say whose it is)." });
        continue;
      }
      try {
        const done = await uploadOne(f, account, kind, (p) => set({ progress: p }));
        set({ ...done, progress: 1 });
      } catch (e) {
        set({ outcome: "rejected", note: e instanceof Error ? e.message : String(e) });
      }
    }
    setBusy(false);
    router.refresh();
  };

  return (
    <Card
      title="Upload Angel statements"
      description="Contract notes (zip or PDF), ledger, tax P&L, trade report or holding report, for any member. Files whose name carries Angel's client code go to that member by themselves."
    >
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-muted">Member account</span>
          <select className={select} value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={busy}>
            <option value="">From the file name</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted">Report type</span>
          <select className={select} value={kind} onChange={(e) => setKind(e.target.value)} disabled={busy}>
            <option value="">From the file name</option>
            {(Object.keys(UPLOAD_KIND_LABEL) as UploadKind[]).map((k) => (
              <option key={k} value={k}>
                {UPLOAD_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void start([...e.dataTransfer.files]);
        }}
        className={`mt-4 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${drag ? "border-brand-blue bg-brand-blue/5" : "border-line"}`}
      >
        <Icon name="download" size={22} />
        <p className="text-sm text-ink">Drop Angel files here</p>
        <p className="text-xs text-muted">PDF, Excel (.xlsx) or zip, up to 100 MB each. Large zips are sent in parts.</p>
        <Button variant="primary" size="md" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? "Uploading…" : "Choose files"}
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.xlsx,.zip"
          className="hidden"
          onChange={(e) => {
            void start([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </div>

      {results.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {results.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block break-all font-medium text-ink">{r.fileName}</span>
                <span className={`block text-xs ${r.outcome === "rejected" ? "text-red-600" : "text-muted"}`}>
                  {r.outcome === "uploading"
                    ? `${Math.round(r.progress * 100)}% sent · ${kindFromName(r.fileName) ? UPLOAD_KIND_LABEL[kindFromName(r.fileName)!] : "type from your choice"}`
                    : r.note}
                </span>
              </span>
              <Badge tone={outcomeMeta[r.outcome].tone} dot>
                {outcomeMeta[r.outcome].label}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
