import { describe, expect, it } from "vitest";
import { amountsByCurrency, formatAmountsByCurrency } from "../format";

describe("amountsByCurrency", () => {
  it("groups mixed-currency bill balances without cross-currency addition", () => {
    expect(amountsByCurrency([
      { amount: 1250, currency: "USD" },
      { amount: 3000, currency: "LBP" },
      { amount: 750, currency: "USD" },
    ])).toEqual([
      { currency: "USD", amount: 2000 },
      { currency: "LBP", amount: 3000 },
    ]);
  });

  it("rejects invalid or overflowing amounts instead of displaying a false total", () => {
    for (const amount of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => amountsByCurrency([{ amount, currency: "USD" }])).toThrow(/invalid financial amount/);
    }
    expect(() => amountsByCurrency([
      { amount: Number.MAX_SAFE_INTEGER, currency: "USD" },
      { amount: 1, currency: "USD" },
    ])).toThrow(/safe integer cents/);
  });

  it("formats each currency with its own label and uses the fallback only for zero totals", () => {
    expect(formatAmountsByCurrency([
      { amount: 1_250, currency: "USD" },
      { amount: 3_000, currency: "LBP" },
    ])).toBe("12.50 USD · 30 LBP");
    expect(formatAmountsByCurrency([], "LBP")).toBe("0 LBP");
  });
});
