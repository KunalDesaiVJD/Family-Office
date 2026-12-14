// Angel "combined ledger" statement (SMIR-<code>-combined-ledger-*.pdf).
import type { ParsedLedger, ParsedLedgerEntry, TextLine } from "./types";
import { allText, dmyToIso, findClientCode, findClientName, isNumber, lineText, monthDayYearToIso, round2, toNumber, tokens } from "./text";

const STOP = /^(In case of any discrepancy|Note\s*:|Statement of|Statements of|Date\s+Exchange)/i;
const EXCHANGE = /^(nse|bse|mcx|ncdex|msei|abl|nsl|ncl)[a-z]*$/i;

export function isLedger(text: string): boolean {
  return /Statements? of Accounts/i.test(text) && /Transaction Details/i.test(text);
}

export function parseLedger(lines: TextLine[]): ParsedLedger {
  const text = allText(lines);
  const period = /as on\s+(.+?)\s+To\s+(.+?\d{4})/i.exec(text);
  const entries: ParsedLedgerEntry[] = [];
  let last: { entry: ParsedLedgerEntry; page: number } | null = null;
  // The PDF holds several books: the combined ledger, then e.g. the Margin
  // Trading Facility ledger, each with its own heading and opening balance.
  let book = "Combined";

  for (const line of lines) {
    const cells = tokens(line);
    if (cells.length === 0) continue;
    const heading = /Statements? of (.+?)\s+as on/i.exec(lineText(line));
    if (heading) book = /margin trading/i.test(heading[1]) ? "MTF" : /combined/i.test(heading[1]) ? "Combined" : heading[1].trim();
    const first = cells[0].text;
    const date = /^\d{2}\/\d{2}\/\d{4}$/.test(first) ? dmyToIso(first) : null;

    if (!date) {
      const t = lineText(line);
      if (STOP.test(t)) {
        last = null;
        continue;
      }
      // A wrapped description: text only, on the same page as the row above.
      if (last && last.page === line.page && !cells.some((c) => isNumber(c.text))) {
        last.entry.description = `${last.entry.description} ${t.replace(/\s{2,}/g, " ")}`.trim();
      }
      continue;
    }

    const rest = cells.slice(1).map((c) => c.text);
    const numbers: number[] = [];
    while (rest.length && isNumber(rest[rest.length - 1]) && numbers.length < 3) {
      numbers.unshift(toNumber(rest.pop() as string));
    }
    let exchange = "";
    if (rest.length && EXCHANGE.test(rest[0])) exchange = rest.shift()!.toLowerCase();
    const description = rest.join(" ").replace(/\s+/g, " ").trim();
    const isOpening = /opening balance/i.test(description);

    let debit = 0;
    let credit = 0;
    let balance: number;
    if (numbers.length >= 3) {
      [debit, credit, balance] = numbers;
    } else if (numbers.length === 2) {
      // Opening balance prints the amount once and the balance.
      balance = numbers[1];
      if (balance >= 0) credit = Math.abs(numbers[0]);
      else debit = Math.abs(numbers[0]);
    } else if (numbers.length === 1) {
      balance = numbers[0];
    } else {
      continue;
    }

    const entry: ParsedLedgerEntry = { book, date, exchange, description, debit, credit, balance, isOpening };
    entries.push(entry);
    last = { entry, page: line.page };
  }

  let balanceBreaks = 0;
  for (let i = 1; i < entries.length; i++) {
    const e = entries[i];
    if (e.isOpening || e.book !== entries[i - 1].book) continue;
    const expected = round2(entries[i - 1].balance - e.debit + e.credit);
    if (Math.abs(expected - e.balance) > 0.05) balanceBreaks++;
  }

  const periodFrom = (period && monthDayYearToIso(period[1])) || entries[0]?.date || "";
  const periodTo = (period && monthDayYearToIso(period[2])) || entries.at(-1)?.date || "";
  return {
    kind: "LEDGER",
    clientCode: findClientCode(text),
    clientName: findClientName(text),
    periodFrom,
    periodTo,
    entries,
    balanceBreaks,
  };
}
