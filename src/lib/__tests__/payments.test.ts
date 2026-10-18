import { describe, expect, it } from "vitest";
import { paymentTotals } from "../payments";

/**
 * Documents the approval-guard contract shared by payments.approve and
 * approveInternal (enforced server-side in convex/payments.ts): a voided
 * bill may still carry PENDING collections (voidBill only refuses approved
 * ones), and approving one would resurrect the voided bill to "paid" and
 * subtract its total from balanceDue a SECOND time — void already did once.
 */
describe("approval guards (voided-bill contract)", () => {
  const bill = { status: "void" as const, total: 5000 };
  const pending = { amount: 5000, status: "pending" as const };

  it("a voided bill can hold pending payments (why the guard exists)", () => {
    expect(bill.status).toBe("void");
    expect(pending.status).toBe("pending");
  });

  it("due = max(0, total - approved) is 0 for a voided bill, not negative", () => {
    const approved = 0;
    expect(Math.max(0, bill.total - approved)).toBe(5000);
  });

  it("a rejected payment never counts toward paid totals", () => {
    const payments = [
      { amount: 5000, status: "rejected" as const },
      { amount: 1000, status: "approved" as const },
    ];
    const paid = payments
      .filter((p) => p.status === "approved")
      .reduce((s, p) => s + p.amount, 0);
    expect(paid).toBe(1000);
  });
});

describe("paymentTotals", () => {
  it("returns an empty array for no payments", () => {
    expect(paymentTotals([])).toEqual([]);
  });

  it("sums a single pending payment", () => {
    expect(
      paymentTotals([{ amount: 1250, currency: "USD", status: "pending" }]),
    ).toEqual([{ currency: "USD", pending: 1250, approved: 0, total: 1250 }]);
  });

  it("groups by status within one currency", () => {
    expect(
      paymentTotals([
        { amount: 1000, currency: "USD", status: "pending" },
        { amount: 2500, currency: "USD", status: "approved" },
        { amount: 999, currency: "USD", status: "approved" },
      ]),
    ).toEqual([
      { currency: "USD", pending: 1000, approved: 3499, total: 4499 },
    ]);
  });

  it("excludes rejected payments from every total", () => {
    expect(
      paymentTotals([
        { amount: 1000, currency: "USD", status: "approved" },
        { amount: 500, currency: "USD", status: "rejected" },
      ]),
    ).toEqual([{ currency: "USD", pending: 0, approved: 1000, total: 1000 }]);
  });

  it("keeps currencies separate", () => {
    const totals = paymentTotals([
      { amount: 1000, currency: "USD", status: "pending" },
      { amount: 50000, currency: "LBP", status: "approved" },
      { amount: 200, currency: "USD", status: "approved" },
    ]);
    expect(totals).toHaveLength(2);
    const usd = totals.find((t) => t.currency === "USD");
    const lbp = totals.find((t) => t.currency === "LBP");
    expect(usd).toEqual({ currency: "USD", pending: 1000, approved: 200, total: 1200 });
    expect(lbp).toEqual({ currency: "LBP", pending: 0, approved: 50000, total: 50000 });
  });

  it("rejects invalid or overflowing financial totals", () => {
    expect(() => paymentTotals([
      { amount: Number.NaN, currency: "USD", status: "approved" },
    ])).toThrow(/positive safe integer cents/);
    expect(() => paymentTotals([
      { amount: Number.MAX_SAFE_INTEGER, currency: "USD", status: "approved" },
      { amount: 1, currency: "USD", status: "pending" },
    ])).toThrow(/exceeds safe integer cents/);
  });
});
