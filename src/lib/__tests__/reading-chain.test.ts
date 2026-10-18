import { describe, expect, it } from "vitest";
import { calculateReadingChain } from "../reading-chain";

describe("calculateReadingChain", () => {
  it("sorts out-of-order entries and derives each delta from the prior period", () => {
    expect(calculateReadingChain([
      { id: "mar", year: 2026, month: 3, currValue: 150 },
      { id: "jan", year: 2026, month: 1, currValue: 100 },
      { id: "feb", year: 2026, month: 2, currValue: 125 },
    ])).toEqual([
      { id: "jan", year: 2026, month: 1, currValue: 100, prevValue: 0, kwh: 100 },
      { id: "feb", year: 2026, month: 2, currValue: 125, prevValue: 100, kwh: 25 },
      { id: "mar", year: 2026, month: 3, currValue: 150, prevValue: 125, kwh: 25 },
    ]);
  });

  it("rejects a historical value that makes a later read impossible", () => {
    expect(() => calculateReadingChain([
      { id: "jan", year: 2026, month: 1, currValue: 200 },
      { id: "feb", year: 2026, month: 2, currValue: 150 },
    ])).toThrow(/below the prior meter value/);
  });

  it("rejects duplicate periods and invalid values", () => {
    expect(() => calculateReadingChain([
      { id: "a", year: 2026, month: 1, currValue: 1 },
      { id: "b", year: 2026, month: 1, currValue: 2 },
    ])).toThrow(/Duplicate reading/);
    expect(() => calculateReadingChain([
      { id: "a", year: 2026, month: 1, currValue: Number.NaN },
    ])).toThrow(/invalid/);
  });

  it("rejects meter values outside the exact integer range", () => {
    expect(() => calculateReadingChain([
      { id: "unsafe", year: 2026, month: 1, currValue: Number.MAX_SAFE_INTEGER + 1 },
    ])).toThrow(/invalid/);
  });
});
