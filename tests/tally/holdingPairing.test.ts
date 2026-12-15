import { describe, expect, it } from "vitest";
import { pairHoldings } from "../../apps/api/src/tally/matcher";

const link = { clientCode: "X10001", itemMap: {} } as never;
const h = (name: string, symbol: string, quantity: number, isin: string) => ({ name, symbol, quantity, isin });

describe("pairing Angel scrips with Tally stock items", () => {
  it("matches by words, initials and joined names, and sums duplicate Tally items", () => {
    const rows = pairHoldings(
      link,
      [
        h("INDIAN OIL CORP EQ", "IOC", 2600, "I1"),
        h("NATIONAL STOCK EX-EQ", "NSE", 370, "I2"),
        h("OM POWER TRANSM - EQ", "OMPOWER", 500, "I3"),
        h("VEDANTA LTD-EQ RE1/-", "VEDL", 500, "I4"),
        h("VEDANTA ALUMINI - EQ", "VAML", 450, "I5"),
        h("ADANI ENTERPR RS.1/-", "ADANIENT", 210, "I6"),
      ],
      [
        { name: "Indian Oil Corp Ltd", quantity: 2600 },
        { name: "NSE", quantity: 370 },
        { name: "OMPOWER", quantity: 500 },
        { name: "VEDANTA LIMITED", quantity: 1100 },
        { name: "VAML", quantity: 50 },
        { name: "ADANI  ENTERPRISES", quantity: 200 },
        { name: "ADANI ENTERPRISES LTD.", quantity: 10 },
        { name: "Bhel", quantity: 100 },
      ],
      [],
    );
    const by = (k: string) => rows.find((r) => r.key === k)!;
    expect(by("I1").tally).toBe(2600);
    expect(by("I2").tally).toBe(370);
    expect(by("I3").tally).toBe(500);
    expect(by("I4").tally).toBe(1100);
    expect(by("I5").tally).toBe(50);
    expect(by("I6").tally).toBe(210);
    expect(by("TALLY:Bhel")).toMatchObject({ angel: 0, tally: 100 });
  });
});
