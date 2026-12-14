// Parse opening lots typed or pasted (from Excel) into the opening positions form.
// One lot per line: SYMBOL, QUANTITY, COST PER UNIT, ACQUIRED ON [, ISIN].
// Columns may be separated by commas or tabs. Dates: yyyy-mm-dd, dd-mm-yyyy or dd/mm/yyyy.

export interface OpeningLot {
  symbol: string;
  quantity: number;
  costPerUnit: number;
  acquiredOn: Date;
  isin: string | null;
}

export interface ParsedOpeningLines {
  lots: OpeningLot[];
  errors: string[];
}

const ISIN = /^IN[A-Z0-9]{9}[0-9]$/;

export function parseLotDate(text: string): Date | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

const toNumber = (s: string): number => Number(s.replace(/[,\s₹]/g, "").replace(/^Rs\.?/i, ""));

export function parseOpeningLines(text: string, asOfDate: Date): ParsedOpeningLines {
  const lots: OpeningLot[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  lines.forEach((line, i) => {
    const n = i + 1;
    const cols = (line.includes("\t") ? line.split("\t") : line.split(/,(?![^"]*"(?:[^"]*"[^"]*")*[^"]*$)/)).map((c) => c.trim().replace(/^"|"$/g, ""));
    if (n === 1 && /symbol/i.test(cols[0] ?? "")) return; // header row
    if (cols.length < 4) {
      errors.push(`Line ${n}: needs symbol, quantity, cost per unit and date.`);
      return;
    }
    const symbol = cols[0].toUpperCase();
    const quantity = toNumber(cols[1]);
    const costPerUnit = toNumber(cols[2]);
    const acquiredOn = parseLotDate(cols[3]);
    const isin = cols[4] ? cols[4].toUpperCase() : null;

    if (!/^[A-Z0-9&.\-]{1,30}$/.test(symbol)) errors.push(`Line ${n}: "${cols[0]}" is not a valid symbol.`);
    else if (!(quantity > 0)) errors.push(`Line ${n}: quantity must be above zero.`);
    else if (!(costPerUnit >= 0) || !Number.isFinite(costPerUnit)) errors.push(`Line ${n}: cost per unit must be a number.`);
    else if (!acquiredOn) errors.push(`Line ${n}: "${cols[3]}" is not a date.`);
    else if (acquiredOn > asOfDate) errors.push(`Line ${n}: bought after the as-of date.`);
    else if (isin && !ISIN.test(isin)) errors.push(`Line ${n}: "${cols[4]}" is not an ISIN.`);
    else lots.push({ symbol, quantity, costPerUnit, acquiredOn, isin });
  });
  return { lots, errors };
}
