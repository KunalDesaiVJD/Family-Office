import "server-only";

import { getDb } from "../db";
import { withTenant } from "../tenant";

export interface AngelAccountDetail {
  id: string;
  clientCode: string;
  holderName: string;
  relationship: string;
  pan: string;
  linkedOnOfficePc: boolean;
  appName: string;
  redirectUrl: string;
  postbackUrl: string;
  backupStaticIp: string;
  notes: string;
}

export interface AngelApiDetails {
  staticIp: string;
  accounts: AngelAccountDetail[];
}

const RELATION: Record<string, string> = {
  SELF: "Self",
  SPOUSE: "Spouse",
  SON: "Son",
  DAUGHTER: "Daughter",
  FATHER: "Father",
  MOTHER: "Mother",
  DAUGHTER_IN_LAW: "Daughter-in-law",
  GRANDSON: "Grandson",
  GRANDDAUGHTER: "Granddaughter",
  RELATIVE: "Relative",
  HUF: "HUF",
  ENTITY: "Entity",
};

/**
 * Everything Angel asks for to map family accounts to the office static IP.
 * Never includes an API key, secret, MPIN, password or TOTP seed.
 */
export function getAngelApiDetails(): Promise<AngelApiDetails> {
  const staticIp = (process.env.FWOS_STATIC_IP ?? "").trim();
  return withTenant({ staticIp, accounts: [] }, async (tenantId) => {
    const rows = await getDb().brokerAccount.findMany({
      where: { tenantId, broker: { in: ["angelone", "Angel One", "ANGEL", "angel"] } },
      include: { member: { include: { panProfile: true } }, apiProfile: true },
      orderBy: [{ credentialRef: { sort: "desc", nulls: "last" } }, { ownerName: "asc" }],
    });
    return {
      staticIp,
      accounts: rows.map((a) => ({
        id: a.id,
        clientCode: a.clientCode,
        holderName: a.member?.name ?? a.ownerName,
        relationship: a.member ? RELATION[a.member.relationship] ?? a.member.relationship : "",
        pan: a.member?.panProfile?.pan ?? "",
        linkedOnOfficePc: Boolean(a.credentialRef?.startsWith("vault:angel/")),
        appName: a.apiProfile?.appName ?? "",
        redirectUrl: a.apiProfile?.redirectUrl ?? "",
        postbackUrl: a.apiProfile?.postbackUrl ?? "",
        backupStaticIp: a.apiProfile?.backupStaticIp ?? "",
        notes: a.apiProfile?.notes ?? "",
      })),
    };
  });
}

/** Plain-text summary to paste into an email to Angel. */
export function angelSummaryText(d: AngelApiDetails): string {
  const primary = d.accounts.find((a) => a.linkedOnOfficePc) ?? d.accounts[0];
  const lines = [
    "Family Wealth OS - Angel One SmartAPI details",
    "",
    `Primary static IP: ${d.staticIp || "(not set)"}`,
    `Backup static IP: ${primary?.backupStaticIp || "(none)"}`,
  ];
  if (primary) {
    lines.push(
      "",
      "Primary account (API owner)",
      `  Client code: ${primary.clientCode}`,
      `  Account holder: ${primary.holderName}`,
      ...(primary.pan ? [`  PAN: ${primary.pan}`] : []),
      `  SmartAPI app name: ${primary.appName || "(fill in)"}`,
      `  Redirect URL: ${primary.redirectUrl || "(fill in)"}`,
      ...(primary.postbackUrl ? [`  Postback URL: ${primary.postbackUrl}`] : []),
    );
  }
  const family = d.accounts.filter((a) => a !== primary);
  if (family.length) {
    lines.push("", "Family accounts to map to the primary account's static IP");
    family.forEach((a, i) => {
      lines.push(`  ${i + 1}. ${a.clientCode} - ${a.holderName}${a.relationship ? ` (${a.relationship})` : ""}${a.pan ? ` - PAN ${a.pan}` : ""}`);
    });
  }
  return lines.join("\n");
}
