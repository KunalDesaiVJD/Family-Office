import { Badge, Card } from "@/components/ui";
import type { BadgeTone } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import type { ServiceHealthEventRow, ServiceHealthRow } from "@/server/data/serviceHealth";

const COMPONENTS: { key: string; label: string }[] = [
  { key: "PORTAL", label: "Portal" },
  { key: "DATABASE", label: "Database" },
  { key: "ENGINE", label: "Angel engine" },
  { key: "PUBLIC_LINK", label: "Public site link" },
  { key: "UPDATE", label: "Last update" },
  { key: "WATCHDOG", label: "Watchdog" },
];

const STATUS_TONE: Record<string, BadgeTone> = {
  OK: "success",
  RUNNING: "info",
  RECOVERING: "warning",
  DOWN: "danger",
  ATTENTION: "danger",
};

const ACTION_LABEL: Record<string, string> = {
  RESTART: "Restarted",
  ROLLBACK: "Rolled back",
  ROLLBACK_FAILED: "Rollback failed",
  START: "Started",
  START_FAILED: "Start failed",
  FUNNEL_ON: "Funnel turned on",
  CHECKED: "Checked",
  RECOVERED: "Recovered",
  SAVED_GOOD_BUILD: "Kept good build",
  UPDATE_OK: "Update installed",
  UPDATE_FAILED: "Update failed",
};

const STALE_MS = 5 * 60_000;

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");

export function ServiceHealthCard({
  components,
  events,
  now,
}: {
  components: ServiceHealthRow[];
  events: ServiceHealthEventRow[];
  now: number;
}) {
  const byKey = new Map(components.map((c) => [c.component, c]));
  const watchdog = byKey.get("WATCHDOG");
  const watchdogStale = !watchdog || now - new Date(watchdog.checkedAt).getTime() > STALE_MS;

  return (
    <Card
      title="Portal health"
      description="The office PC checks itself every minute and repairs the portal on its own: restart, roll back a broken update, start a stopped engine or database, reconnect the public link. Windows is never restarted."
    >
      {watchdogStale && (
        <p className="mb-4 rounded-xl border border-line bg-[#fff7e6] p-3 text-sm text-ink">
          {watchdog
            ? `The watchdog last reported ${formatDateTime(watchdog.checkedAt)}. It is not running right now.`
            : "The watchdog has not reported yet. It starts with the next update on the office PC."}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COMPONENTS.map(({ key, label }) => {
          const row = byKey.get(key);
          return (
            <div key={key} className="space-y-1 rounded-xl border border-line p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-ink">{label}</p>
                <Badge tone={row ? (STATUS_TONE[row.status] ?? "neutral") : "neutral"} dot>
                  {row ? titleCase(row.status) : "No report"}
                </Badge>
              </div>
              {row?.detail && <p className="text-sm text-muted">{row.detail}</p>}
              {row && (
                <p className="text-[12px] text-muted">
                  Since {formatDateTime(row.changedAt)}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {events.length > 0 && (
        <div className="mt-5 space-y-2">
          <p className="text-[12px] font-medium uppercase tracking-wide text-muted">Recent repairs and updates</p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {events.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 p-3 text-sm sm:flex-row sm:items-start sm:gap-4">
                <span className="shrink-0 tabular-nums text-muted sm:w-28">{formatDateTime(e.createdAt)}</span>
                <span className="shrink-0 font-medium text-ink sm:w-40">
                  {ACTION_LABEL[e.action] ?? titleCase(e.action)}
                </span>
                <span className="min-w-0 break-words text-muted">{e.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
