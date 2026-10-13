import { describe, expect, it } from "vitest";
import { requireCents, requireExpenseDate } from "../expenses";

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

describe("expense date validation", () => {
  it("accepts valid calendar dates, including leap day", () => {
    expect(() => requireExpenseDate("2024-02-29")).not.toThrow();
    expect(() => requireExpenseDate("2026-10-11", "Due date")).not.toThrow();
  });

  it.each(["2026-02-29", "2026-02-30", "2026-13-01", "2026-1-01", "not-a-date"])(
    "rejects impossible or non-canonical date %s",
    (date) => {
      expect(() => requireExpenseDate(date)).toThrow(/valid YYYY-MM-DD date/);
    },
  );
});
