// Watches the Angel report folders on the office PC and imports anything new:
// drop a contract note zip, ledger, trade report or tax P&L into its member's
// folder and it reaches the portal within a couple of minutes. Folders are
// scanned (not file-system events), which is reliable for network drives and
// files that are still being copied.
import type { PrismaClient } from "@prisma/client";
import { log } from "../engine/config";
import { listSourceFiles, readSourceFile, type ReportDocument, type SourceFile } from "./reader";
import { StatementStore } from "./store";

const ORDER = { TRADE_SUMMARY: 0, CONTRACT_NOTE: 1, LEDGER: 2, TAX_PNL: 3 } as const;

export interface ScanSummary {
  files: number;
  imported: number;
  known: number;
  superseded: number;
  failed: number;
  messages: string[];
}

export class ReportWatcher {
  private seen = new Map<string, string>();
  private fundsSynced = false;
  private readonly store: StatementStore;

  constructor(
    db: PrismaClient,
    private readonly dirs: string[],
  ) {
    this.store = new StatementStore(db);
  }

  private stamp = (f: SourceFile) => `${f.size}:${Math.round(f.mtimeMs)}`;

  /** Import every new or changed file. Files still being written are left for the next scan. */
  async scan(): Promise<ScanSummary> {
    const summary: ScanSummary = { files: 0, imported: 0, known: 0, superseded: 0, failed: 0, messages: [] };
    if (!this.fundsSynced) {
      // Once per start: ledgers imported before automatic fund entries existed.
      this.fundsSynced = true;
      const changed = await this.store.ledgerFundsAll().catch((e) => {
        log(`Funds Register from ledger failed: ${e instanceof Error ? e.message : e}`);
        return 0;
      });
      if (changed) log(`Funds Register: ${changed} deposits, payouts or settlements recorded or confirmed from Angel's ledger`);
    }
    const files = (await listSourceFiles(this.dirs)).filter((f) => this.seen.get(f.path) !== this.stamp(f));
    const fresh = files.filter((f) => Date.now() - f.mtimeMs > 20_000);
    if (fresh.length === 0) return summary;

    const docs: ReportDocument[] = [];
    for (const file of fresh) {
      try {
        docs.push(...(await readSourceFile(file)));
        this.seen.set(file.path, this.stamp(file));
        summary.files++;
      } catch (error) {
        summary.failed++;
        summary.messages.push(`${file.path}: ${error instanceof Error ? error.message : error}`);
      }
    }

    // Oldest statements first, so the latest download of a period wins.
    const period = (d: ReportDocument) =>
      d.report ? ("periodTo" in d.report ? d.report.periodTo : d.report.tradeDate) : "";
    docs.sort(
      (a, b) =>
        (a.report ? ORDER[a.report.kind] : 9) - (b.report ? ORDER[b.report.kind] : 9) ||
        period(a).localeCompare(period(b)) ||
        a.name.localeCompare(b.name),
    );

    for (const doc of docs) {
      const result = await this.store.importDocument(doc);
      summary[result.outcome]++;
      if (result.outcome === "imported") log(`Imported ${doc.name} (${result.rows} rows)`);
      if (result.outcome === "failed") summary.messages.push(`${doc.name}: ${result.message}`);
    }
    for (const m of summary.messages) log(`Import problem: ${m}`);
    return summary;
  }
}

/** Folders to watch: FWOS_IMPORT_DIRS (separated by ";"), else the standard F:\Family Office ones. */
export function importDirs(): string[] {
  const configured = (process.env.FWOS_IMPORT_DIRS ?? "").split(";").map((d) => d.trim()).filter(Boolean);
  if (configured.length) return configured;
  const root = process.env.FWOS_ROOT ?? "F:\\Family Office";
  return [`${root}\\Angel Reports`, `${root}\\Contract Notes`];
}
