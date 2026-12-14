// Angel One connector status as shown in the portal. Angel is called only by
// the office server (static IP); the portal reads what that sync stored, so
// the status here reflects the last stored sync, not a live call.

import type { ConnectorHealth } from "@/types/angel";

export function getConnectorHealth(input: {
  databaseConnected: boolean;
  accountCount: number;
  lastSyncedAt: string | null;
}): ConnectorHealth {
  const base = {
    connector: "Angel One",
    mode: "live",
    configured: input.databaseConnected,
    readOnly: true,
    tradingEnabled: false,
    baseUrlConfigured: input.databaseConnected,
    lastCheckedAt: input.lastSyncedAt ?? "",
  } as const;

  if (!input.databaseConnected) {
    return {
      ...base,
      state: "live_unconfigured",
      label: "Database not connected",
      tone: "warning",
      message: "The portal is not connected to the database yet, so no figures can be shown.",
    };
  }

  if (input.accountCount === 0 || !input.lastSyncedAt) {
    return {
      ...base,
      state: "live_unconfigured",
      label: "Waiting for first sync",
      tone: "warning",
      message:
        input.accountCount === 0
          ? "No Angel accounts are set up yet. Add them in Master Data; the office server then syncs them every morning."
          : "No Angel sync has been recorded yet. The office server syncs every account after its morning login.",
    };
  }

  return {
    ...base,
    state: "live",
    label: "Live",
    tone: "success",
    message: "Figures are from the office server's last Angel sync. Trading is not enabled yet.",
  };
}

/** True when a professional "not configured" warning should be surfaced. */
export function isLiveUnconfigured(health: ConnectorHealth): boolean {
  return health.state === "live_unconfigured";
}
