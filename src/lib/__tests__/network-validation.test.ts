import { describe, expect, it } from "vitest";
import { assertStatusTransition, assertValidPricing } from "../network-validation";

describe("network pricing validation", () => {
  it("accepts official pricing and zero-cent fixed prices", () => {
    expect(() => assertValidPricing("official", undefined, undefined)).not.toThrow();
    expect(() => assertValidPricing("fixed", 0, undefined)).not.toThrow();
  });

  it("requires a finite non-negative integer fixed amount", () => {
    for (const price of [undefined, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertValidPricing("fixed", price, undefined)).toThrow();
    }
  });

  it("limits percentages to whole values from 1 through 1000", () => {
    expect(() => assertValidPricing("percent", undefined, 1)).not.toThrow();
    expect(() => assertValidPricing("percent", undefined, 1000)).not.toThrow();
    for (const percent of [undefined, 0, -1, 1.5, 1001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => assertValidPricing("percent", undefined, percent)).toThrow();
    }
  });

  it("permits active/suspended changes and prevents reactivating archived assets", () => {
    expect(() => assertStatusTransition("active", "suspended")).not.toThrow();
    expect(() => assertStatusTransition("suspended", "active")).not.toThrow();
    expect(() => assertStatusTransition("archived", "active")).toThrow(
      "Archived assets cannot be reactivated",
    );
    expect(() => assertStatusTransition("archived", "suspended")).toThrow();
  });
});
