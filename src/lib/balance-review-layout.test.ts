import { describe, expect, it } from "vitest";
import { balanceReviewStatus } from "./balance-review-layout";

describe("balance review status", () => {
  it("marks an exact zero difference as a match", () => {
    expect(balanceReviewStatus(0)).toBe("matches");
  });

  it.each([0.01, -0.01, Number.NaN])("requires review when the difference is %s", (difference) => {
    expect(balanceReviewStatus(difference)).toBe("needs_review");
  });
});
