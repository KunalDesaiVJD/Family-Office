// Text lines of a PDF, with each run's left edge, read with pdf.js (pure
// JavaScript, so it runs on the office PC without extra programs).
import type { TextCell, TextLine } from "../../../../src/lib/brokerImport/types";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjs: Promise<PdfJs> | null = null;
const load = () => (pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs"));

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class PdfPasswordError extends Error {}

/** Read every page; `password` opens protected contract notes. */
export async function pdfLines(data: Uint8Array, password?: string): Promise<TextLine[]> {
  const lib = await load();
  const task = lib.getDocument({ data: new Uint8Array(data), password, useSystemFonts: false, verbosity: 0 });
  let doc;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy();
    if (error && typeof error === "object" && "name" in error && error.name === "PasswordException") {
      throw new PdfPasswordError("The PDF needs a password that was not found or did not open it.");
    }
    throw error;
  }
  const lines: TextLine[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const raw of content.items) {
        if (!("str" in raw) || !raw.str.trim()) continue;
        const [, , , d, e, f] = raw.transform as number[];
        items.push({ str: raw.str, x: e, y: f, w: raw.width, h: Math.abs(d) || raw.height || 8 });
      }
      lines.push(...groupLines(items, p));
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return lines;
}

/** Items on (nearly) the same baseline become one line; close items one cell. */
function groupLines(items: Item[], page: number): TextLine[] {
  items.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const item of items) {
    const row = rows.find((r) => Math.abs(r[0].y - item.y) <= Math.max(1.5, item.h * 0.3));
    if (row) row.push(item);
    else rows.push([item]);
  }
  return rows
    .sort((a, b) => b[0].y - a[0].y)
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      const cells: TextCell[] = [];
      let end = -Infinity;
      for (const item of row) {
        const gap = item.x - end;
        const last = cells[cells.length - 1];
        if (last && gap < Math.max(2.5, item.h * 0.45)) {
          last.text += gap > item.h * 0.15 && !last.text.endsWith(" ") ? ` ${item.str}` : item.str;
        } else {
          cells.push({ x: Math.round(item.x * 10) / 10, text: item.str });
        }
        end = Math.max(end, item.x + item.w);
      }
      for (const c of cells) c.text = c.text.replace(/\s+/g, " ").trim();
      return { page, y: Math.round(row[0].y * 10) / 10, cells: cells.filter((c) => c.text) };
    });
}
