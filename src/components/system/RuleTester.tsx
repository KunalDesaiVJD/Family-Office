"use client";

import { useState } from "react";

import { SEGMENT_LABELS } from "@/config/segments";
import { formatCompactINR } from "@/lib/format";
import { matchPolicy } from "@/lib/controlPanel/evaluateOrder";
import type { ApprovalPolicy, TradingSegment } from "@/types/controlPanel";

const REQ: Record<ApprovalPolicy["requirement"], string> = {
  auto_approve: "goes straight to Angel (auto-approve)",
  one_checker: "needs one checker to approve",
  two_checkers: "needs two checkers to approve",
  block: "is blocked",
};

/** Shows which approval rule an example order would hit, using the same logic as the office server. */
export function RuleTester({ policies, accounts }: { policies: ApprovalPolicy[]; accounts: { id: string; label: string }[] }) {
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [segment, setSegment] = useState<TradingSegment>("equity_cash");
  const [value, setValue] = useState(100000);
  const hit = matchPolicy(policies, { brokerAccountId: account, segment, orderValue: value });
  const field = "h-9 w-full rounded-xl border border-line bg-card px-3 text-sm text-ink focus:outline-none";
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Account
          <select value={account} onChange={(e) => setAccount(e.target.value)} className={field}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Segment
          <select value={segment} onChange={(e) => setSegment(e.target.value as TradingSegment)} className={field}>
            {(Object.keys(SEGMENT_LABELS) as TradingSegment[]).map((s) => <option key={s} value={s}>{SEGMENT_LABELS[s]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Order value (Rs)
          <input type="number" min={0} step={1000} value={value} onChange={(e) => setValue(Number(e.target.value) || 0)} className={field} />
        </label>
      </div>
      <p className={`rounded-2xl px-4 py-3 text-sm ${hit ? (hit.requirement === "block" ? "bg-down/10 text-ink" : "bg-raised text-ink") : "bg-down/10 text-ink"}`}>
        {hit ? (
          <>A {formatCompactINR(value)} order matches rule <span className="font-semibold">#{hit.priority} {hit.name}</span> and {REQ[hit.requirement]}.</>
        ) : (
          <>No rule matches a {formatCompactINR(value)} order here, so it is blocked.</>
        )}
      </p>
    </div>
  );
}
