import { describe, expect, it } from "vitest";
import { isWaived, billableServices, type Waivable } from "../waivers";

describe("isWaived", () => {
  it("is false for undefined/null/absent flag", () => {
    expect(isWaived(undefined)).toBe(false);
    expect(isWaived(null)).toBe(false);
    expect(isWaived({})).toBe(false);
    expect(isWaived({ waived: false })).toBe(false);
  });

  it("is true only when the flag is explicitly set", () => {
    expect(isWaived({ waived: true })).toBe(true);
  });
});

describe("billableServices", () => {
  const cable = (code: string, waived?: boolean): Waivable & { code: string } => ({
    code,
    waived,
  });

  it("keeps services without a waiver", () => {
    const items = [cable("TVC-1"), cable("TVC-2", false)];
    expect(billableServices(items).map((s) => s.code)).toEqual(["TVC-1", "TVC-2"]);
  });

  it("drops waived services", () => {
    const items = [cable("TVC-1", true), cable("TVC-2"), cable("TVC-3", true)];
    expect(billableServices(items).map((s) => s.code)).toEqual(["TVC-2"]);
  });

  it("returns an empty array when everything is waived", () => {
    expect(billableServices([cable("A", true), cable("B", true)])).toEqual([]);
  });

  it("handles an empty list", () => {
    expect(billableServices([])).toEqual([]);
  });
});
