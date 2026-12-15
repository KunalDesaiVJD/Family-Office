"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type DragEvent } from "react";

import { Button, SidePanel } from "@/components/ui";
import { Icon } from "@/components/icons";
import { fieldClass, labelClass } from "@/components/ui/form";

const CATEGORIES: [string, string][] = [
  ["OTHER", "Other"],
  ["INSURANCE_POLICY", "Insurance policy"],
  ["TAX_REPORT", "Tax report or return"],
  ["ANGEL_CONTRACT_NOTE", "Angel contract note"],
  ["ANGEL_LEDGER", "Angel ledger"],
  ["ANGEL_TRADE_REPORT", "Angel trade report"],
  ["TALLY_EXPORT", "Tally export"],
];
const MAX = 4 * 1024 * 1024;
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.heic,.webp,.xls,.xlsx,.csv,.doc,.docx,.zip";

/** Upload button plus side panel: drag a file in, or pick one (the phone offers its camera). */
export function DocumentUpload({ members }: { members: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setFile(null);
    setError("");
  }, []);

  const pick = (f: File | undefined | null) => {
    setError("");
    if (!f) return;
    if (f.size > MAX) return setError("Files up to 4 MB only.");
    setFile(f);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const submit = async (form: HTMLFormElement) => {
    if (!file) return setError("Choose a file.");
    setBusy(true);
    setError("");
    const data = new FormData(form);
    data.set("file", file);
    const res = await fetch("/document-vault/upload", { method: "POST", body: data }).catch(() => null);
    setBusy(false);
    const json = (await res?.json().catch(() => null)) as { error?: string } | null;
    if (!res?.ok) return setError(json?.error ?? "Upload failed. Try again.");
    close();
    router.refresh();
  };

  return (
    <>
      <Button size="md" onClick={() => setOpen(true)} leftIcon={<Icon name="plus" size={16} />}>
        Upload
      </Button>
      <SidePanel open={open} onClose={close} title="Upload a document" description="Stored encrypted on the office PC. PDF, photo, Excel, Word, CSV or zip, up to 4 MB.">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={drop}
            onClick={() => input.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${over ? "border-brand-blue bg-brand-blue/5" : "border-line hover:border-brand-blue/50"}`}
          >
            <Icon name="documents" size={22} />
            {file ? (
              <span className="text-sm font-medium text-ink">{file.name} · {Math.max(1, Math.round(file.size / 1024))} KB</span>
            ) : (
              <span className="text-sm text-muted">Drop a file here, or tap to choose or take a photo</span>
            )}
            <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-name">Name (optional)</label>
            <input id="doc-name" name="name" maxLength={160} placeholder={file?.name ?? "e.g. HDFC Life policy 2026"} className={fieldClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-category">Category</label>
            <select id="doc-category" name="category" className={fieldClass} defaultValue="OTHER">
              {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="doc-owner">Member</label>
            <select id="doc-owner" name="owner" className={fieldClass} defaultValue="">
              <option value="">Family (no one member)</option>
              {members.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          {error && <p role="alert" className="text-sm text-down">{error}</p>}
          <Button type="submit" disabled={busy || !file}>{busy ? "Uploading…" : "Upload"}</Button>
        </form>
      </SidePanel>
    </>
  );
}
