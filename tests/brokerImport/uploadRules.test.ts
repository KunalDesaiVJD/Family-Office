import { describe, expect, it } from "vitest";
import {
  clientCodeFromName,
  kindFromName,
  lastStatementDay,
  missingContractNoteDays,
  systematicName,
  weekdaysBetween,
} from "@/lib/brokerImport/uploadRules";

describe("statement upload rules", () => {
  it("reads the report kind and client code from Angel's file names", () => {
    expect(kindFromName("SMIR-A7236-contract-note-15122026_151953_APR-SEP.zip")).toBe("CONTRACT_NOTE");
    expect(kindFromName("SMIR-D45470-combined-ledger-02062026_163516.pdf")).toBe("LEDGER");
    expect(kindFromName("D45470-client-taxpnl-statement-02062026_163952.xlsx")).toBe("TAX_PNL");
    expect(kindFromName("SMIR-K57677-trade-report-summary---datewise-14122026_195259.pdf")).toBe("TRADE_SUMMARY");
    expect(kindFromName("SMIR-K57677-holding-report-14122026_193041.pdf")).toBe("HOLDING_REPORT");
    expect(kindFromName("scan.pdf")).toBeNull();
    expect(clientCodeFromName("SMIR-J375611-combined-ledger-12052026_112740.pdf")).toBe("J375611");
    expect(clientCodeFromName("D45470-client-taxpnl-statement-02062026_163952.xlsx")).toBe("D45470");
    expect(clientCodeFromName("ledger.pdf")).toBeNull();
  });

  it("keeps Angel's own names and renames anything else to Angel's pattern", () => {
    const at = new Date("2026-12-15T13:30:05Z"); // 19:00:05 IST
    expect(systematicName("SMIR-D45470-combined-ledger-15122026_120000.pdf", "LEDGER", "D45470", at)).toBe("SMIR-D45470-combined-ledger-15122026_120000.pdf");
    expect(systematicName("Dixita ledger Dec.pdf", "LEDGER", "d45470", at)).toBe("SMIR-D45470-combined-ledger-15122026_190005.pdf");
    expect(systematicName("pnl.xlsx", "TAX_PNL", "D45470", at)).toBe("D45470-client-taxpnl-statement-15122026_190005.xlsx");
  });

  it("knows the last statement day and the weekdays behind it", () => {
    expect(lastStatementDay(new Date("2026-12-15T13:30:00Z"))).toBe("2026-12-15"); // Tue 19:00 IST
    expect(lastStatementDay(new Date("2026-12-15T06:30:00Z"))).toBe("2026-12-14"); // Tue noon IST
    expect(lastStatementDay(new Date("2026-12-14T06:30:00Z"))).toBe("2026-12-11"); // Mon noon IST -> Fri
    expect(weekdaysBetween("2026-12-11", "2026-12-15")).toBe(2);
  });

  it("lists trade days without a contract note", () => {
    expect(missingContractNoteDays(["2026-12-01", "2026-12-02", "2026-12-02"], ["2026-12-02"])).toEqual(["2026-12-01"]);
  });
});
