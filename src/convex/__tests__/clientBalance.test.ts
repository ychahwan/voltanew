import { describe, expect, it } from "vitest";
import { calculateClientBalance } from "../clientBalance";

describe("client balance derivation", () => {
  it("uses remaining amounts on both open and partial bills, ignoring pending payments", () => {
    const balance = calculateClientBalance(
      "tenant-a",
      [
        { _id: "open", tenantId: "tenant-a", status: "open", total: 1000 },
        { _id: "partial", tenantId: "tenant-a", status: "partial", total: 1200 },
        { _id: "paid", tenantId: "tenant-a", status: "paid", total: 500 },
        { _id: "void", tenantId: "tenant-a", status: "void", total: 900 },
        { _id: "foreign", tenantId: "tenant-b", status: "open", total: 700 },
      ],
      [
        { tenantId: "tenant-a", billId: "partial", status: "approved", amount: 400 },
        { tenantId: "tenant-a", billId: "partial", status: "pending", amount: 300 },
        { tenantId: "tenant-a", billId: "paid", status: "approved", amount: 500 },
        { tenantId: "tenant-b", billId: "foreign", status: "approved", amount: 200 },
      ],
    );

    expect(balance).toBe(1800);
  });

  it("does not let payments for a different tenant reduce the balance", () => {
    expect(
      calculateClientBalance(
        "tenant-a",
        [{ _id: "bill", tenantId: "tenant-a", status: "open", total: 1000 }],
        [{ tenantId: "tenant-b", billId: "bill", status: "approved", amount: 1000 }],
      ),
    ).toBe(1000);
  });

  it("rejects non-integer or unsafe source money instead of silently calculating it", () => {
    expect(() => calculateClientBalance(
      "tenant-a",
      [{ _id: "bill", tenantId: "tenant-a", status: "open", total: 10.5 }],
      [],
    )).toThrow(/bill total/);

    expect(() => calculateClientBalance(
      "tenant-a",
      [{ _id: "bill", tenantId: "tenant-a", status: "open", total: 1000 }],
      [{ tenantId: "tenant-a", billId: "bill", status: "approved", amount: Number.MAX_SAFE_INTEGER + 1 }],
    )).toThrow(/approved payment/);
  });
});
