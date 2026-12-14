"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { stockHref } from "@/lib/portfolio/stockHref";
import { baseSymbol } from "@/lib/portfolio/stockView";

/**
 * A symbol that opens the Stock page. Use it wherever a share is named
 * (holdings, orders, trades, lots, exceptions) so every stock leads somewhere.
 */
export function StockLink({ symbol, children, className = "" }: { symbol: string; children?: ReactNode; className?: string }) {
  if (!symbol) return <>{children}</>;
  return (
    <Link
      href={stockHref(symbol)}
      prefetch={false}
      onClick={(e) => e.stopPropagation()}
      className={`font-semibold text-ink underline-offset-4 hover:text-brand-blue hover:underline dark:hover:text-blue-300 ${className}`}
    >
      {children ?? baseSymbol(symbol)}
    </Link>
  );
}
