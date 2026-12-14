// Parse every statement in the given folders and print what would be
// imported, with the self-checks, without touching the database:
//   npx tsx apps/api/src/importers/dryRun.ts "F:\Family Office\Angel Reports" ...
import { listSourceFiles, readSourceFile } from "./reader";

const round = (n: number) => Math.round(n * 100) / 100;

async function main(): Promise<void> {
  const dirs = process.argv.slice(2);
  const files = await listSourceFiles(dirs);
  const verbose = process.env.FWOS_IMPORT_VERBOSE === "1";
  for (const file of files) {
    for (const doc of await readSourceFile(file)) {
      const r = doc.report;
      if (!r) {
        console.log(`SKIP  ${doc.name}: ${doc.error}`);
        continue;
      }
      if (r.kind === "LEDGER") {
        console.log(`LEDGER ${r.clientCode} ${r.periodFrom}..${r.periodTo} entries=${r.entries.length} breaks=${r.balanceBreaks} closing=${r.entries.filter((e) => e.book === "Combined").at(-1)?.balance} books=${[...new Set(r.entries.map((e) => e.book))].join(",")}`);
      } else if (r.kind === "TRADE_SUMMARY") {
        const bad = r.dayTotals.filter((d) => Math.abs(d.grandTotal - d.computed) > 0.05);
        const segments = [...new Set(r.dayTotals.map((d) => d.segment))].join(",");
        console.log(`TRADES ${r.clientCode} ${r.periodFrom}..${r.periodTo} trades=${r.trades.length} days=${r.dayTotals.length} segments=${segments} dayMismatch=${bad.length}`);
        if (verbose) for (const d of bad) console.log(`   mismatch ${d.date} ${d.segment} printed=${d.grandTotal} rows=${d.computed}`);
        if (verbose) for (const t of r.trades.filter((t) => t.product !== "DELIVERY")) console.log(`   ${t.tradeDate} ${t.segment} ${t.symbol} ${t.side} ${t.quantity} ${t.product}`);
      } else if (r.kind === "CONTRACT_NOTE") {
        const brokerage = round(r.trades.reduce((s, t) => s + t.brokerage, 0));
        const noIsin = r.trades.filter((t) => !t.isin && t.product !== "FNO").length;
        console.log(`CN     ${r.clientCode} ${r.tradeDate} no=${r.contractNoteNo} trades=${r.trades.length} obligations=${r.obligations.map((o) => o.exchange).join(",")} brokerage=${brokerage}/${r.totalBrokerage} noIsin=${noIsin}  [${doc.name}]`);
        if (verbose || r.trades.length === 0) for (const t of r.trades.slice(0, 50)) console.log(`   ${t.exchange}-${t.segment} ${t.symbol} ${t.side} ${t.quantity}@${t.price} ${t.product} isin=${t.isin ?? "-"}`);
      } else {
        const sum = (k: "netPnl" | "longTerm" | "shortTerm") => round(r.realised.reduce((s, x) => s + x[k], 0));
        const cats = [...new Set(r.realised.map((x) => `${x.category}:${x.section}`))].join(" | ");
        console.log(`TAXPNL ${r.clientCode} FY${r.financialYear} ${r.periodFrom}..${r.periodTo} rows=${r.realised.length} net=${sum("netPnl")} lt=${sum("longTerm")} st=${sum("shortTerm")} taxable=${r.summary["Total Taxable P&L"]} dividends=${r.dividends.length}`);
        if (verbose) console.log(`   sections: ${cats}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
