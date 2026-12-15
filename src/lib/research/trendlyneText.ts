// Parser for the text Trendlyne's MCP tools return: an indented outline of
// "key: value" lines, "a | b | c" tables (first row is the header) and JSON
// array rows. Pure, no imports, so the office PC engine can use it too.

export type TlValue = string | number | boolean | null | TlValue[] | { [k: string]: TlValue };
export type TlObject = { [k: string]: TlValue };

function scalar(raw: string): TlValue {
  const v = raw.trim();
  if (v === "" || v === "None" || v === "null") return null;
  if (v === "True") return true;
  if (v === "False") return false;
  if (/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(v)) return Number(v);
  if ((v.startsWith("{") && v.endsWith("}")) || (v.startsWith("[") && v.endsWith("]"))) {
    try {
      return JSON.parse(v) as TlValue;
    } catch {
      return v;
    }
  }
  return v;
}

const indentOf = (l: string) => l.length - l.trimStart().length;
const isTableLine = (l: string) => l.includes(" | ") || /\S \|$/.test(l.trimEnd()) || /^\| /.test(l.trim());

function splitRow(line: string, width: number, header: string[]): string[] {
  const parts = line.trim().split(" | ");
  // A trailing empty cell loses its space ("a | b | "): keep the count right.
  if (line.trimEnd().endsWith(" |")) parts[parts.length - 1] = parts[parts.length - 1].replace(/ \|$/, "");
  while (parts.length < width) parts.push("");
  if (parts.length === width) return parts;
  // Free text that itself holds " | ": fold the extra into the longest text column.
  const fold = ["descriptionHTML", "description", "remarks"].map((h) => header.indexOf(h)).find((i) => i >= 0) ?? width - 1;
  const head = parts.slice(0, fold);
  const tail = parts.slice(parts.length - (width - fold - 1));
  return [...head, parts.slice(fold, parts.length - (width - fold - 1)).join(" | "), ...tail];
}

function table(lines: string[]): TlObject[] {
  const header = lines[0].trim().split(" | ").map((h) => h.replace(/ \|$/, "").trim());
  return lines.slice(1).map((l) => {
    const cells = splitRow(l, header.length, header);
    const row: TlObject = {};
    header.forEach((h, i) => (row[h] = scalar(cells[i] ?? "")));
    return row;
  });
}

function arrays(lines: string[]): TlValue[] {
  const out: TlValue[] = [];
  for (const l of lines) {
    try {
      out.push(...(JSON.parse(`[${l.trim()}]`) as TlValue[]));
    } catch {
      out.push(l.trim());
    }
  }
  return out;
}

function block(lines: string[]): TlValue {
  const body = lines.filter((l) => l.trim() !== "");
  if (!body.length) return null;
  const first = body[0].trim();
  const base = indentOf(body[0]);
  const flat = body.every((l) => indentOf(l) === base);
  if (flat && first.startsWith("[")) return arrays(body);
  if (flat && isTableLine(body[0]) && !/^[^|]+:\s/.test(first)) return table(body);
  if (flat && !/^[^\s|][^|]*?:(\s|$)/.test(first)) return body.map((l) => l.trim()).join("\n");
  return outline(body);
}

function outline(lines: string[]): TlObject {
  const out: TlObject = {};
  const base = indentOf(lines[0]);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || indentOf(line) !== base) continue;
    const m = /^(\s*)([^:]+?):(?:\s(.*))?$/.exec(line);
    if (!m) continue;
    const key = m[2].trim();
    const rest = m[3];
    if (rest !== undefined && rest.trim() !== "") {
      out[key] = scalar(rest);
      continue;
    }
    const child: string[] = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === "" || indentOf(lines[i + 1]) > base)) child.push(lines[++i]);
    out[key] = block(child);
  }
  return out;
}

/** Parse one tool answer. Accepts the raw tool text or its {"result": "..."} wrapper. */
export function parseTrendlyne(raw: string): TlObject {
  let text = raw;
  try {
    const j = JSON.parse(raw) as { result?: unknown };
    if (typeof j?.result === "string") text = j.result;
  } catch {
    // Already plain text.
  }
  const lines = text.replace(/\r/g, "").split("\n");
  return lines.some((l) => l.trim()) ? outline(lines.filter((l) => l.trim() !== "")) : {};
}

const str = (v: TlValue | undefined) => (v === null || v === undefined ? "" : String(v));

/** Keep only what the stock window shows of a news answer (the raw one runs to hundreds of KB). */
export function slimNews(parsed: TlObject, limit = 25): TlObject {
  const list = Array.isArray(parsed.newsList) ? (parsed.newsList as TlObject[]) : [];
  return {
    newsList: list.slice(0, limit).map((n) => ({
      pubDate: str(n.pubDate),
      title: str(n.title),
      description: str(n.description).slice(0, 700),
      postType: str(n.postType),
      source: str(n.source),
      url: str(n.url),
      pdfUrl: str(n.pdfUrl),
    })),
  };
}
