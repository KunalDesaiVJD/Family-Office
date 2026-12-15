"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { globalSearch, type SearchHit } from "@/app/(app)/searchActions";
import { Icon, type IconName } from "@/components/icons";
import { Portal } from "@/components/ui/Portal";
import { goShortcuts, matchCommand, pageCommands } from "@/lib/commands";

interface Row {
  group: string;
  label: string;
  detail?: string;
  href: string;
  icon: IconName;
  hint?: string;
}

const RECENT_KEY = "fwos.search.recent";
const GROUP_ICON: Record<SearchHit["group"], IconName> = {
  Stocks: "chart",
  Contracts: "chart",
  Members: "family",
  Accounts: "broker",
  Policies: "insurance",
  Documents: "documents",
};

function readRecent(): Row[] {
  try {
    const rows = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as Row[];
    return Array.isArray(rows) ? rows.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function remember(row: Row) {
  try {
    const rest = readRecent().filter((r) => r.href !== row.href);
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ ...row, group: "Recent" }, ...rest].slice(0, 5)));
  } catch {
    // Private mode: no history, nothing else changes.
  }
}

/** Whether a key press belongs to a text field (shortcuts must not fire there). */
function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

/**
 * One search box for the whole portal (Ctrl K or / on desktop, the search
 * button on phones): screens, stocks and F&O contracts, members, accounts,
 * policies and documents. Also owns the "g then key" jump shortcuts.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<Row[]>([]);
  const [showKeys, setShowKeys] = useState(false);
  const [pending, startSearch] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Global keys: Ctrl/Cmd K and "/" open search, "?" lists shortcuts, "g" then a letter jumps.
  useEffect(() => {
    let goAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowKeys(false);
        onOpenChange(!open);
        return;
      }
      if (open || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setShowKeys(false);
        onOpenChange(true);
      } else if (e.key === "?") {
        e.preventDefault();
        setShowKeys(true);
        onOpenChange(true);
      } else if (e.key === "g") {
        goAt = Date.now();
      } else if (Date.now() - goAt < 1200) {
        const target = goShortcuts.find((c) => c.key === e.key.toLowerCase());
        goAt = 0;
        if (target) {
          e.preventDefault();
          router.push(target.href);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange, router]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHits([]);
    setActive(0);
    setRecent(readRecent());
    const t = setTimeout(() => inputRef.current?.focus(), 10);
    return () => clearTimeout(t);
  }, [open]);

  // Server search, a moment after typing stops.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => startSearch(async () => setHits(await globalSearch(q))), 180);
    return () => clearTimeout(t);
  }, [query]);

  const rows = useMemo<Row[]>(() => {
    const q = query.trim();
    if (!q) {
      return [
        ...recent,
        ...pageCommands.map((c) => ({ group: "Go to", label: c.label, href: c.href, icon: c.icon, hint: c.key ? `G ${c.key.toUpperCase()}` : undefined })),
      ];
    }
    const pages = pageCommands
      .filter((c) => matchCommand(c, q))
      .slice(0, 6)
      .map((c) => ({ group: "Screens", label: c.label, href: c.href, icon: c.icon, hint: c.key ? `G ${c.key.toUpperCase()}` : undefined }));
    return [...hits.map((h) => ({ ...h, icon: GROUP_ICON[h.group] })), ...pages];
  }, [query, hits, recent]);

  useEffect(() => setActive(0), [rows.length, query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (!open) return null;

  const go = (row: Row) => {
    remember(row);
    onOpenChange(false);
    router.push(row.href);
  };
  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && rows[active]) {
      e.preventDefault();
      go(rows[active]);
    } else if (e.key === "Escape") {
      onOpenChange(false);
    }
  };

  let lastGroup = "";
  return (
    <Portal>
      <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-950/50 backdrop-blur-[2px] sm:px-4 sm:pt-[12vh]" onMouseDown={() => onOpenChange(false)}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search"
          onMouseDown={(e) => e.stopPropagation()}
          className="flex h-[100dvh] w-full flex-col overflow-hidden bg-card pt-[env(safe-area-inset-top)] shadow-2xl ring-1 ring-line sm:h-auto sm:max-h-[70vh] sm:max-w-xl sm:rounded-2xl sm:pt-0"
        >
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Icon name="search" size={18} className="shrink-0 text-muted" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowKeys(false);
              }}
              onKeyDown={onInputKey}
              placeholder="Search stocks, members, accounts, screens"
              aria-label="Search"
              className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted focus:outline-none"
            />
            {pending && <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-brand-blue" aria-label="Searching" />}
            <button onClick={() => onOpenChange(false)} className="shrink-0 rounded-md px-2 py-1 text-[12px] font-medium text-muted hover:bg-raised hover:text-ink">
              <span className="hidden sm:inline">Esc</span>
              <span className="sm:hidden">Cancel</span>
            </button>
          </div>

          {showKeys ? (
            <Shortcuts />
          ) : (
            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-2">
              {rows.length === 0 && (
                <p className="px-5 py-8 text-center text-sm text-muted">
                  {query.trim().length < 2 ? "Type two letters to search." : pending ? "Searching" : `Nothing found for "${query.trim()}".`}
                </p>
              )}
              {rows.map((row, i) => {
                const heading = row.group !== lastGroup ? row.group : null;
                lastGroup = row.group;
                return (
                  <div key={`${row.group}:${row.href}:${i}`}>
                    {heading && <p className="px-5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted">{heading}</p>}
                    <button
                      data-row={i}
                      onMouseMove={() => setActive(i)}
                      onClick={() => go(row)}
                      className={`flex w-full items-center gap-3 px-5 py-2.5 text-left ${i === active ? "bg-raised" : ""}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface text-muted ring-1 ring-line">
                        <Icon name={row.icon} size={15} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium text-ink">{row.label}</span>
                        {row.detail && <span className="block truncate text-[12px] text-muted">{row.detail}</span>}
                      </span>
                      {row.hint && <kbd className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted sm:inline">{row.hint}</kbd>}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="hidden items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-[11px] text-muted sm:flex">
            <span>
              <Kbd>↑</Kbd> <Kbd>↓</Kbd> move · <Kbd>Enter</Kbd> open · <Kbd>Esc</Kbd> close
            </span>
            <button onClick={() => setShowKeys((s) => !s)} className="font-medium hover:text-ink">
              {showKeys ? "Back to search" : "Keyboard shortcuts"} <Kbd>?</Kbd>
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-line px-1 font-mono text-[10px]">{children}</kbd>;
}

function Shortcuts() {
  const general: [string, string][] = [
    ["Ctrl K or /", "Search anything"],
    ["?", "This list"],
    ["Esc", "Close a panel or search"],
  ];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">General</p>
      <dl className="mt-2 divide-y divide-line">
        {general.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-2 text-[13px]">
            <dt className="text-ink">{v}</dt>
            <dd><kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted">{k}</kbd></dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 text-[11px] font-semibold uppercase tracking-wider text-muted">Go to (press G, then the letter)</p>
      <dl className="mt-2 divide-y divide-line">
        {goShortcuts.map((c) => (
          <div key={c.href} className="flex justify-between gap-3 py-2 text-[13px]">
            <dt className="text-ink">{c.label}</dt>
            <dd><kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-muted">G {c.key?.toUpperCase()}</kbd></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
