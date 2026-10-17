import { describe, expect, it } from "vitest";
import {
  customerBillStatus,
  customerOutstanding,
  type CustomerBillLike,
} from "../../../mobile/src/lib/billStatus";
import { formatBillBalance } from "../../../mobile/src/lib/money";

const bill = (over: Partial<CustomerBillLike>): CustomerBillLike => ({
  status: "open",
  total: 2100,
  paidAmount: 0,
  pendingAmount: 0,
  dueAmount: undefined,
  ...over,
});

describe("mobile customer bill status", () => {
  it("shows a paid bill as paid", () => {
    expect(customerBillStatus(bill({ status: "paid" }))).toBe("paid");
  });

  it("shows an untouched bill as open and a partially paid bill as partial", () => {
    expect(customerBillStatus(bill({}))).toBe("open");
    expect(customerBillStatus(bill({ status: "partial", paidAmount: 500, dueAmount: 1600 }))).toBe(
      "partial",
    );
  });

  it("collapses Payment pending (pending collections reserve the full total) to paid", () => {
    // Collector collected everything in cash; the admin has not approved yet.
    expect(customerBillStatus(bill({ pendingAmount: 2100, dueAmount: 2100 }))).toBe("paid");
    // Mixed: part approved, the rest pending.
    expect(
      customerBillStatus(bill({ paidAmount: 500, pendingAmount: 1600, dueAmount: 1600 })),
    ).toBe("paid");
  });

  it("collapses the settling race (approved covers total, row not yet flipped) to paid", () => {
    expect(customerBillStatus(bill({ paidAmount: 2100 }))).toBe("paid");
  });

  it("keeps partial coverage pending as not paid", () => {
    expect(customerBillStatus(bill({ pendingAmount: 500, dueAmount: 2100 }))).toBe("open");
  });

  it("balance card treats reserved-payment bills as settled", () => {
    const bills = (
      [
        bill({ status: "paid" }),
        bill({ pendingAmount: 2100, dueAmount: 2100 }),
        bill({}),
      ] as CustomerBillLike[]
    ).map((b) => ({ ...b, currency: "USD" }));
    // Only the untouched open bill contributes to the outstanding balance.
    expect(customerOutstanding(bills).reduce((s, b) => s + b.dueAmount, 0)).toBe(2100);
    // And credit currency formatting stays via formatBillBalance
    // (formatMoney trims ".00" for USD — existing convention).
    expect(formatBillBalance(customerOutstanding(bills))).toBe("$21");
  });

  it("never leaks void as paid", () => {
    expect(customerBillStatus(bill({ status: "void" }))).toBe("void");
  });
});
