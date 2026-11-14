import { describe, expect, it } from "vitest";
import { parseManualReadingValue } from "../../../mobile/src/features/manual-reading/reading-value";

describe("manual meter reading value", () => {
  it("accepts a non-negative whole meter value", () => {
    expect(parseManualReadingValue("001250")).toBe(1250);
    expect(parseManualReadingValue("0")).toBe(0);
  });

  it("rejects blank, decimal, negative, and unsafe values", () => {
    for (const value of ["", "  ", "1.5", "-1", "9007199254740992", "12kWh"]) {
      expect(parseManualReadingValue(value), value).toBeNull();
    }
  });
});
