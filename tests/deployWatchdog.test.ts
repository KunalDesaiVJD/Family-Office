import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The portal must repair itself on the office PC without anyone opening a
// session (Kunal, 17 Dec 2026): a watchdog task, a kept last good build, and
// updates that switch to a new build only when it passes the health check.
const read = (f: string) => readFileSync(`deploy/windows/${f}`, "utf8");

describe("self-healing watchdog", () => {
  it("is registered by every update, restart and install", () => {
    for (const f of ["update.ps1", "restart.ps1", "install.ps1"]) {
      expect(read(f)).toMatch(/Register-WatchdogTask/);
    }
    const common = read("common.ps1");
    expect(common).toMatch(/RepetitionInterval \(New-TimeSpan -Minutes 1\)/);
    expect(common).toMatch(/-User 'SYSTEM'/);
    expect(common).toMatch(/'watchdog\.ps1', 'fwos-health\.ps1'/);
  });

  it("restarts the portal, rolls back a broken build and stands aside during updates", () => {
    const w = read("watchdog.ps1");
    expect(w).toMatch(/Restart-PortalTask/);
    expect(w).toMatch(/Restore-LastGoodPortal/);
    expect(w).toMatch(/UpdateLock/);
    expect(w).toMatch(/Send-FwosHealth/);
  });

  it("update.ps1 keeps the last good build and checks health before switching", () => {
    const u = read("update.ps1");
    expect(u).toMatch(/Save-LastGoodPortal/);
    expect(u).toMatch(/Test-PortalBuild/);
    expect(u).toMatch(/Wait-PortalHealthy/);
    expect(u).toMatch(/Restore-LastGoodPortal/);
    expect(u.indexOf("UpdateLock")).toBeLessThan(u.indexOf("Build-Portal"));
  });

  it("checks that a build accepts sign-in from the public site", () => {
    expect(read("fwos-health.ps1")).toMatch(/serverActions'\]\['allowedOrigins'\]/);
  });
});
