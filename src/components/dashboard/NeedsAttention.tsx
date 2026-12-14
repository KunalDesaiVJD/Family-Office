import Link from "next/link";

import type { AttentionItem, AttentionTone } from "@/server/data/attention";

const DOT: Record<AttentionTone, string> = {
  danger: "bg-down",
  warning: "bg-amber-500",
  info: "bg-brand-blue",
};

const BUTTON: Record<AttentionTone, string> = {
  danger: "bg-down/15 text-down hover:bg-down/25",
  warning: "bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-300",
  info: "bg-brand-blue/10 text-brand-blue hover:bg-brand-blue/20",
};

/** Home's single to-do list: each row says what is wrong and has the button that fixes it. */
export function NeedsAttention({ items }: { items: AttentionItem[] }) {
  return (
    <section className="rounded-xl3 bg-card p-5 shadow-card sm:p-6" aria-labelledby="needs-attention">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="needs-attention" className="text-[17px] font-semibold text-ink">
          Needs your attention
        </h2>
        <span className="text-[13px] tabular-nums text-muted">
          {items.length ? `${items.length} ${items.length === 1 ? "item" : "items"}` : "All clear"}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="py-6 text-sm text-muted">
          Nothing is waiting: no orders to approve, no rejections, funds agree with Angel and the books reconcile.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((it) => (
            <li key={it.id}>
              <Link href={it.href} prefetch={false} className="group flex items-center gap-3 py-3">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[it.tone]}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-ink">{it.title}</span>
                  <span className="block truncate text-xs text-muted sm:whitespace-normal">{it.detail}</span>
                </span>
                <span className={`shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition ${BUTTON[it.tone]}`}>
                  {it.action}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
