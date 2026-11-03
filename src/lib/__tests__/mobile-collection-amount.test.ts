import { describe, expect, it } from "vitest";
import { collectableBillAmount } from "../../../mobile/src/lib/collectionAmount";

describe("mobile bill collection capacity", () => {
  it("offers no second collection when the entire bill is awaiting approval", () => {
    expect(collectableBillAmount({
      status: "open", total: 1550, paidAmount: 0, pendingAmount: 1550,
    })).toBe(0);
  });

  it("prefills only the unreserved part of a partially paid bill", () => {
    expect(collectableBillAmount({
      status: "partial", total: 2100, paidAmount: 500, pendingAmount: 600,
    })).toBe(1000);
  });

  it("retains the full collectible balance when there are no pending payments", () => {
    expect(collectableBillAmount({
      status: "open", total: 1550, paidAmount: 0, pendingAmount: 0,
    })).toBe(1550);
  });

  it.each(["void", "paid", "unknown"])("offers no collection for a %s bill", (status) => {
    expect(collectableBillAmount({ status, total: 1550, paidAmount: 0, pendingAmount: 0 })).toBe(0);
  });

  it("fails closed for malformed financial state", () => {
    for (const invalid of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      for (const field of ["total", "paidAmount", "pendingAmount"] as const) {
        expect(collectableBillAmount({
          status: "open", total: 1550, paidAmount: 0, pendingAmount: 0, [field]: invalid,
        })).toBe(0);
      }
    }
  });
});
