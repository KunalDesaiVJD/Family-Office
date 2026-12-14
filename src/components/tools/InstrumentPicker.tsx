"use client";

import { useEffect, useRef, useState } from "react";

import { findInstruments } from "@/app/(app)/broker-hub/trade/actions";
import type { InstrumentOption } from "@/server/data/trading";

export const fieldCls = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand-blue focus:outline-none";
export const labelCls = "mb-1 block text-xs font-medium text-muted";

/** Symbol search over Angel's instrument list, optionally limited to some exchanges. */
export function InstrumentPicker({
  value,
  onChange,
  exchanges,
  placeholder = "Type at least 2 letters, e.g. SBIN",
}: {
  value: InstrumentOption | null;
  onChange: (i: InstrumentOption | null) => void;
  exchanges?: readonly string[];
  placeholder?: string;
}) {
  const [query, setQuery] = useState(value?.symbol ?? "");
  const [options, setOptions] = useState<InstrumentOption[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    if (value && query === value.symbol) return;
    const mine = ++seq.current;
    const timer = setTimeout(async () => {
      const found = query.trim().length >= 2 ? await findInstruments(query) : [];
      if (mine === seq.current) setOptions(exchanges ? found.filter((o) => exchanges.includes(o.exchange)) : found);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, value, exchanges]);

  return (
    <div className="relative">
      <input
        className={fieldCls}
        autoComplete="off"
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          onChange(null);
        }}
      />
      {!value && options.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white shadow-card">
          {options.map((o) => (
            <li key={`${o.exchange}-${o.token}`}>
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => {
                  onChange(o);
                  setQuery(o.symbol);
                  setOptions([]);
                }}
              >
                <span className="font-medium text-ink">{o.symbol}</span>
                <span className="text-xs text-muted">
                  {o.exchange}
                  {o.expiry ? ` · ${o.expiry}` : ""}
                  {o.lotSize > 1 ? ` · lot ${o.lotSize}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {value && (
        <p className="mt-1 text-xs text-muted">
          {value.name} · {value.exchange} · lot {value.lotSize} · tick {value.tickSize}
        </p>
      )}
    </div>
  );
}
