import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db", () => ({ getDb: () => ({}) }));
vi.mock("@/server/tenant", () => ({ withTenant: async (f: unknown) => f }));

const { angelSummaryText } = await import("@/server/data/angelApi");

describe("Angel summary text", () => {
  it("lists the IP, the primary account and the family accounts, and no secrets", () => {
    const base = { relationship: "", pan: "", appName: "", redirectUrl: "", postbackUrl: "", backupStaticIp: "", notes: "" };
    const text = angelSummaryText({
      staticIp: "122.170.117.104",
      accounts: [
        { ...base, id: "a", clientCode: "K57677", holderName: "Kunal Desai", linkedOnOfficePc: true, appName: "FWOS", redirectUrl: "https://example.com/cb" },
        { ...base, id: "b", clientCode: "K67561", holderName: "Kunal Desai HUF", relationship: "HUF", linkedOnOfficePc: false },
      ],
    });
    expect(text).toContain("Primary static IP: 122.170.117.104");
    expect(text).toContain("Client code: K57677");
    expect(text).toContain("SmartAPI app name: FWOS");
    expect(text).toContain("1. K67561 - Kunal Desai HUF (HUF)");
    expect(text.toLowerCase()).not.toMatch(/mpin|totp|secret|api key/);
  });
});
