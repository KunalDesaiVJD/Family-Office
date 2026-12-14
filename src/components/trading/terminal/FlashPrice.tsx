"use client";

import { useEffect, useRef, useState } from "react";

import { price } from "./format";

/** A price that flashes green when it ticks up and red when it ticks down. */
export function FlashPrice({ value, className = "" }: { value: number | null | undefined; className?: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = value;
    if (before == null || value == null || before === value) return;
    setFlash(value > before ? "up" : "down");
    const t = setTimeout(() => setFlash(null), 450);
    return () => clearTimeout(t);
  }, [value]);
  const bg = flash === "up" ? "bg-emerald-100" : flash === "down" ? "bg-red-100" : "bg-transparent";
  return <span className={`rounded px-1 tabular-nums transition-colors duration-300 ${bg} ${className}`}>{price(value)}</span>;
}
