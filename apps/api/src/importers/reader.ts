// Finds Angel statements in the watched folders and parses them. Contract
// note zips are opened in memory; nothing is written to disk.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { isTaxPnl, parsePdfReport, parseTaxPnl, type ParsedReport, type SheetRows } from "../../../../src/lib/brokerImport";
import { pdfLines } from "./pdfText";

const EXTENSIONS = new Set([".pdf", ".xlsx", ".zip"]);
/** Angel's holding report is skipped: live holdings come from SmartAPI. */
const SKIP = /holding-report/i;

export interface SourceFile {
  path: string;
  size: number;
  mtimeMs: number;
}

export interface ReportDocument {
  /** File name, or "zip name > entry name" for a file inside a zip. */
  name: string;
  sourcePath: string;
  hash: string;
  report: ParsedReport | null;
  error?: string;
}

export async function listSourceFiles(dirs: string[]): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 6) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile() && EXTENSIONS.has(path.extname(e.name).toLowerCase()) && !SKIP.test(e.name) && !e.name.startsWith("~$")) {
        const s = await stat(full);
        out.push({ path: full, size: s.size, mtimeMs: s.mtimeMs });
      }
    }
  };
  for (const dir of dirs) if (existsSync(dir)) await walk(dir, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

/** PASSWORD.txt in the file's folder (or its parent) opens protected PDFs. */
async function passwordFor(filePath: string): Promise<string | undefined> {
  for (const dir of [path.dirname(filePath), path.dirname(path.dirname(filePath))]) {
    for (const name of ["PASSWORD.txt", "password.txt", "Password.txt"]) {
      const p = path.join(dir, name);
      if (existsSync(p)) return (await readFile(p, "utf8")).trim().split(/\r?\n/)[0]?.trim() || undefined;
    }
  }
  return undefined;
}

async function parsePdf(data: Uint8Array, password: string | undefined): Promise<ParsedReport | null> {
  try {
    return parsePdfReport(await pdfLines(data));
  } catch (error) {
    if (!password) throw error;
    return parsePdfReport(await pdfLines(data, password));
  }
}

export async function workbookSheets(data: Uint8Array): Promise<SheetRows[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
  return wb.worksheets.map((ws) => {
    const rows: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as unknown[];
      rows.push(Array.isArray(values) ? values.slice(1) : []);
    });
    return { name: ws.name, rows };
  });
}

async function parseOne(name: string, sourcePath: string, data: Uint8Array, password?: string): Promise<ReportDocument> {
  const hash = sha256(data);
  try {
    const ext = path.extname(name).toLowerCase();
    let report: ParsedReport | null = null;
    if (ext === ".pdf") report = await parsePdf(data, password);
    else if (ext === ".xlsx") {
      const sheets = await workbookSheets(data);
      report = isTaxPnl(sheets) ? parseTaxPnl(sheets) : null;
    }
    return { name, sourcePath, hash, report, error: report ? undefined : "Not a recognised Angel statement." };
  } catch (error) {
    return { name, sourcePath, hash, report: null, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Parse one source file; a zip yields one document per PDF or Excel inside. */
export async function readSourceFile(file: SourceFile): Promise<ReportDocument[]> {
  const data = new Uint8Array(await readFile(file.path));
  const base = path.basename(file.path);
  const password = await passwordFor(file.path);
  if (path.extname(file.path).toLowerCase() !== ".zip") return [await parseOne(base, file.path, data, password)];

  const zip = await JSZip.loadAsync(data);
  const docs: ReportDocument[] = [];
  const entries = Object.values(zip.files)
    .filter((e) => !e.dir && EXTENSIONS.has(path.extname(e.name).toLowerCase()) && !SKIP.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const inner = await entry.async("uint8array");
    docs.push(await parseOne(`${base} > ${entry.name}`, file.path, inner, password));
  }
  return docs;
}
