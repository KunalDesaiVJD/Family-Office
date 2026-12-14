// Small helpers shared by the statement parsers.
import type { IsoDate, TextCell, TextLine } from "./types";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

/** "05/11/2026" or "05-11-2026" (day first) or "2026-11-05" to "2026-11-05". */
export function dmyToIso(value: string): IsoDate | null {
  const s = value.trim();
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** "Dec 01 2026", "APR 1 2026" to "2026-12-01". */
export function monthDayYearToIso(value: string): IsoDate | null {
  const m = /([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(value);
  if (!m) return null;
  const month = MONTHS[m[1].toLowerCase()];
  return month ? `${m[3]}-${pad(month)}-${pad(+m[2])}` : null;
}

/** "1,02,120.02", "- 35288.18", "(12.5)" to a number; NaN when not a number. */
export function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (value === null || value === undefined) return NaN;
  let s = String(value).trim();
  if (!s) return NaN;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (/^-\s*/.test(s)) {
    negative = !negative;
    s = s.replace(/^-\s*/, "");
  }
  s = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return NaN;
  const n = Number(s);
  return negative ? -n : n;
}

export const isNumber = (value: string): boolean => !Number.isNaN(toNumber(value));

/** Number or 0. */
export const num0 = (value: unknown): number => {
  const n = toNumber(value);
  return Number.isNaN(n) ? 0 : n;
};

export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The line's cells joined, with two spaces between cells. */
export function lineText(line: TextLine): string {
  return line.cells.map((c) => c.text).join("  ").trim();
}

/** Every line's text, in reading order. */
export function allText(lines: TextLine[]): string {
  return lines.map(lineText).join("\n");
}

/**
 * Split a line into cells, also splitting any cell that holds several numbers
 * separated by spaces (PDF text runs sometimes merge neighbouring columns).
 */
export function tokens(line: TextLine): TextCell[] {
  const out: TextCell[] = [];
  for (const cell of line.cells) {
    const parts = cell.text.trim().split(/\s{2,}/);
    if (parts.length > 1) {
      for (const p of parts) if (p) out.push({ x: cell.x, text: p });
    } else if (cell.text.trim()) {
      out.push({ x: cell.x, text: cell.text.trim() });
    }
  }
  return out;
}

/** Trading code printed on Angel statements ("K57677", "K57677(YA/SMIR)"). */
export function findClientCode(text: string): string {
  const m =
    /Client Code\s*\(UCC\)\s*:?\s*([A-Z0-9]+)/i.exec(text) ??
    /Trading Code\s*:?\s*([A-Z0-9]+)/i.exec(text) ??
    /Client Id\s*:?\s*([A-Z0-9]+)/i.exec(text);
  return m ? m[1].toUpperCase() : "";
}

export function findClientName(text: string): string {
  const m = /(?:Client Name|Name)\s*:\s*([A-Z][A-Z .]+?)(?:\s{2,}|\n|$)/.exec(text);
  return m ? m[1].trim() : "";
}

/** Indian financial year of a date: "2026-27". */
export function financialYearOf(date: IsoDate): string {
  const [y, m] = date.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
