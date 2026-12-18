import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 18 Dec 2026 outage: `npm ci` stalled on the office PC, the auto-update task
// was killed at its 2-hour limit before update.ps1 restarted the portal, the
// same commit was retried every two hours, and the keep-alive check never ran
// in market hours. These guard each part of the fix.
const read = (f: string) => readFileSync(`deploy/windows/${f}`, "utf8");

describe("update hang protection", () => {
  it("every build step runs with a time limit and is killed when it overruns", () => {
    const c = read("common.ps1");
    expect(c).toMatch(/function Invoke-InApp\([^)]*\$TimeoutMinutes/);
    expect(c).toMatch(/WaitForExit\(\$TimeoutMinutes/);
    expect(c).toMatch(/taskkill\.exe \/F \/T/);
  });

  it("update.ps1 installs packages before stopping the portal", () => {
    const u = read("update.ps1");
    expect(u.indexOf("Install-AppPackages")).toBeGreaterThan(-1);
    expect(u.indexOf("Install-AppPackages")).toBeLessThan(u.indexOf("Stop-Portal"));
    expect(u.indexOf("Stop-Portal")).toBeLessThan(u.indexOf("Build-Portal"));
  });

  it("auto-update keeps the portal running before the market-hours exit", () => {
    const a = read("auto-update.ps1");
    expect(a.indexOf("Start-ScheduledTask")).toBeLessThan(a.indexOf("$mins -ge 525"));
    expect(a).toMatch(/stale update lock/);
  });

  it("auto-update marks a commit failed before trying it, so a killed run is not retried", () => {
    const a = read("auto-update.ps1");
    const mark = a.indexOf("Set-Content -Path $failedRef");
    expect(mark).toBeGreaterThan(-1);
    expect(mark).toBeLessThan(a.indexOf("'update.ps1'"));
  });
});
