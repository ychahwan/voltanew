import { describe, expect, it } from "vitest";
import { paymentReceiptHtml, receiptHtml, type ReceiptBill } from "../receipt";

const bill: ReceiptBill = {
  _id: "bill-a", year: 2026, month: 9, currency: "USD", lines: [], total: 1000,
  status: "open", paidAmount: 400, dueAmount: 600, client: null,
  tenantName: "Tenant", stationStatus: null,
};

describe("financial print wording", () => {
  it("prints an unpaid bill as a statement, not a payment receipt", () => {
    const html = receiptHtml(bill, "Tenant", "operational");
    expect(html).toContain("Bill statement");
    expect(html).toContain("Remaining due");
    expect(html).not.toContain("PAID IN FULL");
    expect(html).not.toContain("Payment Receipt");
  });

  it("marks a voided bill cancelled even if its remaining due is zero", () => {
    const html = receiptHtml({ ...bill, status: "void", paidAmount: 0, dueAmount: 0 }, "Tenant", "operational");
    expect(html).toContain("CANCELLED");
    expect(html).not.toContain("PAID IN FULL");
  });

  it("identifies the actual pending collection on its acknowledgement", () => {
    const html = paymentReceiptHtml({
      paymentId: "payment-a", billId: bill._id, year: bill.year, month: bill.month,
      currency: bill.currency, clientName: "Ada", clientCode: "A", clientAddress: "Street",
      tenantName: "Tenant", stationStatus: "operational", total: 1000,
      paidBefore: 0, amountReceived: 400, remainingDue: 600, method: "Cash",
    });
    expect(html).toContain("payment-a");
    expect(html).toContain("Pending approval");
    expect(html).toContain("Balance if this collection is approved");
  });
});
