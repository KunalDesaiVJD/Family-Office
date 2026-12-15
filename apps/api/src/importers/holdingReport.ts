// Angel's "Statement of DP Transaction cum Holding" (holding-report PDF): the
// demat quantity of every scrip at the end of the period. Used to match Tally
// stock for members whose holdings do not come live from Angel's API.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { TextLine } from "../../../../src/lib/brokerImport/types";
import { pdfLines } from "./pdfText";

export interface HoldingReportRow {
  isin: string;
  name: string;
  quantity: number;
  /** Angel's closing amount (quantity x its closing price). */
  value: number;
}

export interface HoldingReport {
  clientCode: string;
  asOf: string;
  rows: HoldingReportRow[];
}

const ISIN = /^IN[A-Z0-9]{10}$/;
const num = (s: string) => Number(s.replace(/,/g, ""));

export function parseHoldingReport(lines: TextLine[]): HoldingReport | null {
  let clientCode = "";
  let asOf = "";
  const rows: HoldingReportRow[] = [];
  let current: { isin: string; name: string } | null = null;
  for (const line of lines) {
    const texts = line.cells.map((c) => c.text.trim());
    const joined = texts.join(" ");
    const period = /Holding for the Period\s*:\s*(\d{4}-\d{2}-\d{2})\s+TO\s+(\d{4}-\d{2}-\d{2})/i.exec(joined);
    if (period) asOf = period[2];
    if (texts[0] === "Trading Code") clientCode = texts[texts.length - 1];
    if (ISIN.test(texts[0] ?? "")) {
      current = { isin: texts[0], name: (texts[1] ?? "").trim() };
      continue;
    }
    if (current && texts.some((t) => t === "CLOSING BALANCE")) {
      const nums = texts.filter((t) => /^-?[\d,]+(\.\d+)?$/.test(t)).map(num);
      // debit, credit, balance, amount
      if (nums.length >= 3) rows.push({ ...current, quantity: nums[2], value: nums[3] ?? 0 });
      current = null;
    }
  }
  if (!clientCode || !asOf) return null;
  return { clientCode, asOf, rows };
}

/** The holding report with the latest period end for a client, from the report folders. */
export async function latestHoldingReport(dirs: string[], clientCode: string): Promise<HoldingReport | null> {
  const files: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 4) await walk(p, depth + 1);
      else if (e.isFile() && new RegExp(`-${clientCode}-holding-report-.*\\.pdf$`, "i").test(e.name)) files.push(p);
    }
  };
  for (const d of dirs) await walk(d, 0);
  let best: HoldingReport | null = null;
  for (const f of files) {
    try {
      await stat(f);
      const report = parseHoldingReport(await pdfLines(new Uint8Array(await readFile(f))));
      if (report && report.clientCode.toUpperCase() === clientCode.toUpperCase() && (!best || report.asOf > best.asOf)) best = report;
    } catch {
      // An unreadable file is skipped; the next download replaces it.
    }
  }
  return best;
}
