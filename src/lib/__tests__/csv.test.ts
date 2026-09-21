import { describe, expect, it } from "vitest";
import { toCsv } from "../csv";

describe("toCsv", () => {
  it("joins header and rows", () => {
    expect(
      toCsv(
        ["name", "amount"],
        [
          ["Fuel", "45.00"],
          ["Oil", "12.50"],
        ],
      ),
    ).toBe("name,amount\nFuel,45.00\nOil,12.50");
  });

  it("escapes commas and quotes", () => {
    expect(toCsv(["desc"], [['Generator "big", 5kW']])).toBe(
      'desc\n"Generator ""big"", 5kW"',
    );
  });

  it("escapes embedded newlines", () => {
    expect(toCsv(["note"], [["line1\nline2"]])).toBe('note\n"line1\nline2"');
  });

  it("escapes leading = to prevent CSV injection", () => {
    expect(toCsv(["f"], [["=SUM(A1)"]])).toBe('f\n"\'=SUM(A1)"');
    expect(toCsv(["f"], [["@cmd"]])).toBe('f\n"\'@cmd"');
  });

  it("renders null/undefined as empty cells", () => {
    expect(toCsv(["a", "b"], [["x", null]])).toBe("a,b\nx,");
  });
});
