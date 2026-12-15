"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { useStockWindow, type OpenOptions } from "@/components/stock/window/StockWindowProvider";
import { stockHref } from "@/lib/portfolio/stockHref";
import { baseSymbol } from "@/lib/portfolio/stockView";

/**
 * A symbol that opens the stock window (chart, overview, fundamentals, the
 * family's holding, news, orders). Use it wherever a share is named so every
 * stock leads somewhere. Ctrl or Cmd click still opens the Stock page in a
 * new tab.
 */
export function StockLink({ symbol, children, className = "", open }: { symbol: string; children?: ReactNode; className?: string; open?: OpenOptions }) {
  const stock = useStockWindow();
  if (!symbol) return <>{children}</>;
  return (
    <Link
      href={stockHref(symbol)}
      prefetch={false}
      onClick={(e) => {
        e.stopPropagation();
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        stock.open({ symbol: baseSymbol(symbol) }, open);
      }}
      className={`font-semibold text-ink underline-offset-4 hover:text-brand-blue hover:underline dark:hover:text-blue-300 ${className}`}
    >
      {children ?? baseSymbol(symbol)}
    </Link>
  );
}
