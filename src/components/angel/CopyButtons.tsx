"use client";

import { useState } from "react";

const btn = "inline-flex h-9 items-center rounded-xl border border-line bg-white px-3 text-sm font-medium text-ink hover:bg-slate-50";

/** Copy one value to the clipboard, with a short "Copied" confirmation. */
export function CopyValue({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      className="text-xs font-medium text-brand-blue hover:underline"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** Copy everything, or download it as a text file, ready to send to Angel. */
export function SummaryActions({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className={`${btn} border-brand-blue bg-brand-blue text-white hover:bg-brand-royal`}
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        }}
      >
        {done ? "Copied to clipboard" : "Copy all for Angel"}
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => {
          const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = "angel-smartapi-details.txt";
          a.click();
          URL.revokeObjectURL(url);
        }}
      >
        Download as text
      </button>
    </div>
  );
}
