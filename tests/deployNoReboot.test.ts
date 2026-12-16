import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Standing rule (Kunal, 16 Dec 2026): the office PC is never restarted without
// his written approval for that restart. No deploy or helper script may
// restart, shut down or log off Windows; the updater restarts only the app.
const ROOTS = ["deploy", "scripts"];
const SCRIPT = /\.(ps1|psm1|cmd|bat|sh|ts|js|mjs)$/i;
const FORBIDDEN: RegExp[] = [
  /\bRestart-Computer\b/i,
  /\bStop-Computer\b/i,
  /\bshutdown(\.exe)?\s+[/-][a-z]/i,
  /\bWin32Shutdown\b/i,
  /\bInitiateSystemShutdown/i,
  /\bExitWindowsEx\b/i,
  /\blogoff(\.exe)?\b/i,
  /\bwuauclt\b.*\/RebootNow/i,
  /\bUsoClient\b.*\bRestartDevice\b/i,
];

function files(dir: string): string[] {
  let out: string[] = [];
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out = out.concat(files(path));
    else if (SCRIPT.test(name)) out.push(path);
  }
  return out;
}

describe("office PC restart rule", () => {
  const scripts = ROOTS.flatMap((root) => files(root));

  it("finds the Windows deploy scripts", () => {
    expect(scripts.some((f) => f.endsWith("auto-update.ps1"))).toBe(true);
  });

  it.each(scripts)("%s never restarts or shuts down Windows", (file) => {
    const text = readFileSync(file, "utf8");
    const hits = FORBIDDEN.filter((re) => re.test(text)).map(String);
    expect(hits).toEqual([]);
  });
});

describe("Windows Update no-restart policy", () => {
  it("update.ps1 applies it on every update", () => {
    expect(readFileSync("deploy/windows/update.ps1", "utf8")).toMatch(/Set-NoAutoRestartPolicy/);
    const common = readFileSync("deploy/windows/common.ps1", "utf8");
    expect(common).toMatch(/NoAutoRebootWithLoggedOnUsers 1/);
    expect(common).toMatch(/AUOptions 4/);
  });
});
