// Rules for statements the office staff upload through the portal: what kind
// of Angel report a file is, whose it is, where it is filed and which
// statements are still missing. Pure functions; the upload route and the
// coverage screen use them.

export type UploadKind = "CONTRACT_NOTE" | "LEDGER" | "TAX_PNL" | "TRADE_SUMMARY" | "HOLDING_REPORT";

export const UPLOAD_KIND_LABEL: Record<UploadKind, string> = {
  CONTRACT_NOTE: "Contract notes",
  LEDGER: "Ledger",
  TAX_PNL: "Tax P&L",
  TRADE_SUMMARY: "Trade report",
  HOLDING_REPORT: "Holding report",
};

/** The slug Angel uses in its own file names, used for files renamed on upload. */
const KIND_SLUG: Record<UploadKind, string> = {
  CONTRACT_NOTE: "contract-note",
  LEDGER: "combined-ledger",
  TAX_PNL: "client-taxpnl-statement",
  TRADE_SUMMARY: "trade-report-summary---datewise",
  HOLDING_REPORT: "holding-report",
};

export const UPLOAD_EXTENSIONS = [".pdf", ".xlsx", ".zip"] as const;
export const UPLOAD_MAX_BYTES = 100 * 1024 * 1024;

export function extensionOf(name: string): string {
  const m = /\.[A-Za-z0-9]+$/.exec(name.trim());
  return m ? m[0].toLowerCase() : "";
}

/** The report kind from Angel's file name, or null when the name does not say. */
export function kindFromName(name: string): UploadKind | null {
  const n = name.toLowerCase();
  if (/contract[-_ ]?note|^cn[_-]/.test(n)) return "CONTRACT_NOTE";
  if (/holding[-_ ]?report|holding[-_ ]?statement/.test(n)) return "HOLDING_REPORT";
  if (/tax[-_ ]?p&?n?l|taxpnl/.test(n)) return "TAX_PNL";
  if (/ledger/.test(n)) return "LEDGER";
  if (/trade[-_ ]?report|trade[-_ ]?summary|tradebook/.test(n)) return "TRADE_SUMMARY";
  if (extensionOf(n) === ".xlsx") return "TAX_PNL";
  return null;
}

/** An Angel client code written in the file name (e.g. "SMIR-D45470-..." or "D45470-client-..."). */
export function clientCodeFromName(name: string): string | null {
  const m = /(?:^|[-_ .])([A-Z]{1,2}\d{4,7})(?=[-_ .])/i.exec(name);
  return m ? m[1].toUpperCase() : null;
}

/** File name to save under: Angel's own name when it already is one, else Angel's pattern. */
export function systematicName(original: string, kind: UploadKind, clientCode: string, at: Date): string {
  const ext = extensionOf(original);
  const code = clientCodeFromName(original);
  const clean = original.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
  if (code === clientCode.toUpperCase() && kindFromName(original) === kind) return clean;
  const ist = new Date(at.getTime() + 330 * 60_000).toISOString();
  const stamp = `${ist.slice(8, 10)}${ist.slice(5, 7)}${ist.slice(0, 4)}_${ist.slice(11, 13)}${ist.slice(14, 16)}${ist.slice(17, 19)}`;
  const prefix = kind === "TAX_PNL" ? "" : "SMIR-";
  return `${prefix}${clientCode.toUpperCase()}-${KIND_SLUG[kind]}-${stamp}${ext}`;
}

/** Folder name for a member who has no folder yet: the owner's name in capitals. */
export function memberFolderName(ownerName: string): string {
  return ownerName.replace(/[\\/:*?"<>|.]+/g, " ").replace(/\s+/g, " ").trim().toUpperCase() || "UNKNOWN";
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/**
 * The last trading day whose statements Angel should already have: today
 * after 6 pm India time on a weekday, else the weekday before. Exchange
 * holidays are not known here, so a holiday can show as one day behind.
 */
export function lastStatementDay(now: Date): string {
  const ist = new Date(now.getTime() + 330 * 60_000);
  let d = ist.toISOString().slice(0, 10);
  if (ist.getUTCHours() < 18) d = addDays(d, -1);
  while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, -1);
  return d;
}

/** Weekdays after `from` up to and including `to`. */
export function weekdaysBetween(from: string, to: string): number {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (weekday(d) !== 0 && weekday(d) !== 6) n++;
  return n;
}

/** Trade days Angel reported (trade report or ledger bills) with no contract note yet. */
export function missingContractNoteDays(tradeDays: Iterable<string>, contractNoteDays: Iterable<string>): string[] {
  const have = new Set(contractNoteDays);
  return [...new Set(tradeDays)].filter((d) => !have.has(d)).sort();
}
