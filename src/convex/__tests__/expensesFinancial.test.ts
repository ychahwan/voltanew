import { describe, expect, it } from "vitest";
import { requireCents } from "../expenses";

describe("expense amount validation", () => {
  it("accepts positive integer minor units", () => {
    expect(() => requireCents(1)).not.toThrow();
    expect(() => requireCents(Number.MAX_SAFE_INTEGER)).not.toThrow();
  });

  it.each([0, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid or imprecise minor-unit amount %s",
    (amount) => {
      expect(() => requireCents(amount)).toThrow(/positive integer of cents/);
    },
  );
});
