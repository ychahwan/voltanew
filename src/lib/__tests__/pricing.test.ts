import { describe, expect, it } from "vitest";
import { resolveServicePrice, type PriceOverride } from "../pricing";

describe("resolveServicePrice", () => {
  const official = 500; // cents

  it("uses official price when no override is set", () => {
    expect(resolveServicePrice(undefined, official)).toBe(500);
  });

  it("uses explicit fixed override", () => {
    const o: PriceOverride = { mode: "fixed", value: 700 };
    expect(resolveServicePrice(o, official)).toBe(700);
  });

  it("fixed override can be below or above official", () => {
    expect(resolveServicePrice({ mode: "fixed", value: 0 }, official)).toBe(0);
    expect(resolveServicePrice({ mode: "fixed", value: 100000 }, official)).toBe(100000);
  });

  it("percent override scales the official price", () => {
    expect(resolveServicePrice({ mode: "percent", value: 50 }, 500)).toBe(250); // 50% of $5.00
    expect(resolveServicePrice({ mode: "percent", value: 120 }, 500)).toBe(600); // above official
    expect(resolveServicePrice({ mode: "percent", value: 100 }, 500)).toBe(500);
  });

  it("percent override rounds fractional cents to nearest cent", () => {
    // 33% of 500 = 165 exactly; 17% of 333 = 56.61 → 57
    expect(resolveServicePrice({ mode: "percent", value: 33 }, 500)).toBe(165);
    expect(resolveServicePrice({ mode: "percent", value: 17 }, 333)).toBe(57);
    expect(resolveServicePrice({ mode: "percent", value: 50 }, 1)).toBe(1);
  });

  it("rejects percentage conversions outside the safe-cent range", () => {
    expect(() => resolveServicePrice(
      { mode: "percent", value: 101 },
      Number.MAX_SAFE_INTEGER,
    )).toThrow(/exceeds safe integer cents/);
    expect(() => resolveServicePrice(
      { mode: "percent", value: 50 },
      Number.MAX_SAFE_INTEGER + 1,
    )).toThrow(/Official price must be non-negative safe integer cents/);
  });

  it("keeps exact cents when the intermediate product is outside Number's integer precision", () => {
    // The old number calculation rounded this to 270215977642228 cents,
    // while the exact 3% half-up result is 270215977642229 cents.
    expect(resolveServicePrice(
      { mode: "percent", value: 3 },
      9_007_199_254_740_950,
    )).toBe(270_215_977_642_229);
  });

  it("ignores percent override when official price is missing", () => {
    expect(resolveServicePrice({ mode: "percent", value: 50 }, null)).toBe(null);
  });

  it("ignores malformed overrides", () => {
    expect(resolveServicePrice({ mode: "fixed", value: -5 }, official)).toBe(500);
    expect(resolveServicePrice({ mode: "fixed", value: 12.5 }, official)).toBe(500); // non-integer cents
    expect(resolveServicePrice({ mode: "percent", value: -10 }, official)).toBe(500);
    expect(resolveServicePrice({ mode: "percent", value: 0 }, official)).toBe(500); // 0% = meaningless, treat as unset
  });
});
