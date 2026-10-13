import { describe, expect, it } from "vitest";
import { validateSettingsFinancialInput } from "../settings-validation";

describe("billing settings validation", () => {
  it("accepts zero prices and a valid custom switch catalog", () => {
    expect(
      validateSettingsFinancialInput({
        defaultCablePrice: 0,
        kwhRate: 0,
        switchFixedCost: 0,
        billDueDays: 0,
        vatRatePercent: 0,
        switchTypes: [{ capacity: 10, kind: "mono", fixedCost: 0 }],
      }),
    ).toEqual({ switchTypes: [{ capacity: 10, kind: "mono", fixedCost: 0 }] });
  });

  it.each([
    ["defaultCablePrice", -1],
    ["defaultCablePrice", Number.NaN],
    ["defaultCablePrice", Number.POSITIVE_INFINITY],
    ["defaultCablePrice", Number.MAX_SAFE_INTEGER + 1],
    ["kwhRate", -1],
    ["switchFixedCost", 1.5],
    ["switchFixedCost", Number.MAX_SAFE_INTEGER + 1],
    ["billDueDays", -1],
    ["billDueDays", 0.5],
  ] as const)("rejects invalid %s value %s", (key, value) => {
    expect(() => validateSettingsFinancialInput({ [key]: value })).toThrow();
  });

  it.each([-0.01, 100.01, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid VAT rate %s",
    (vatRatePercent) => {
      expect(() => validateSettingsFinancialInput({ vatRatePercent })).toThrow(/TVA rate/);
    },
  );

  it("rejects duplicate or unsafe switch catalog prices", () => {
    expect(() =>
      validateSettingsFinancialInput({
        switchTypes: [
          { capacity: 10, kind: "mono" },
          { capacity: 10, kind: "mono" },
        ],
      }),
    ).toThrow(/Invalid switch type/);
    expect(() =>
      validateSettingsFinancialInput({
        switchTypes: [{ capacity: 10, kind: "mono", fixedCost: Number.MAX_SAFE_INTEGER + 1 }],
      }),
    ).toThrow(/Invalid switch type/);
  });
});
