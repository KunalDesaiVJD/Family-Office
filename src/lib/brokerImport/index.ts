import type { ParsedContractNote, ParsedLedger, ParsedTradeSummary, TextLine } from "./types";
import { isContractNote, parseContractNote } from "./contractNote";
import { isLedger, parseLedger } from "./ledger";
import { allText } from "./text";
import { isTradeSummary, parseTradeSummary } from "./tradeSummary";

export * from "./types";
export { parseTaxPnl, isTaxPnl, type SheetRows } from "./taxPnl";
export { parseLedger, parseTradeSummary, parseContractNote };
export { financialYearOf } from "./text";

/** Recognise an Angel PDF statement from its text and parse it. */
export function parsePdfReport(lines: TextLine[]): ParsedLedger | ParsedTradeSummary | ParsedContractNote | null {
  const head = allText(lines.filter((l) => l.page <= 2));
  if (isContractNote(head)) return parseContractNote(lines);
  if (isTradeSummary(head)) return parseTradeSummary(lines);
  if (isLedger(head)) return parseLedger(lines);
  return null;
}
