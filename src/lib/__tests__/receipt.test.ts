import { describe, expect, it } from "vitest";
import {
  paymentReceiptHtml,
  PREVIEW_CSS,
  PRINT_CSS,
  receiptPrintCss,
  receiptHtml,
  type ReceiptBill,
} from "../receipt";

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

  it("shows both saved bill currencies using the generation-time rate", () => {
    const html = receiptHtml({
      ...bill,
      currency: "LBP",
      lines: [{ key: "tv:1", label: "TV cable", unitPrice: 315_400_000, quantity: 1, amount: 315_400_000, unitPriceUsd: 3516, amountUsd: 3516 }],
      total: 315_400_000,
      totalUsd: 3516,
      usdToLbpRate: 89_700,
      paidAmount: 0,
      dueAmount: 315_400_000,
    }, "Tenant", "operational");

    expect(html).toContain('<span class="money-pair">');
    expect(html).toContain('<span class="money-secondary">35.16 USD</span>');
    expect(html).toContain("Rate used: 1 USD = 89,700 LBP");
    expect(html).toContain("Remaining due");
  });

  it("prints statements on 210 × 98 mm paper and keeps paired currencies on their own lines", () => {
    expect(PRINT_CSS).toContain("size: 210mm 98mm");
    expect(PRINT_CSS).toContain("height: 90mm");
    expect(PRINT_CSS).toContain("grid-template-columns: 18% 27% minmax(0, 55%)");
    expect(PRINT_CSS).toContain("break-before: page");
    expect(PRINT_CSS).toContain("white-space: nowrap");
    expect(PREVIEW_CSS).toContain("money-pair");
    expect(PRINT_CSS).toContain("direction: rtl; text-align: right");
    expect(PRINT_CSS).toContain("overflow-wrap: anywhere");
    expect(PREVIEW_CSS).toContain("aspect-ratio: var(--receipt-ratio-width, 202) / var(--receipt-ratio-height, 90)");
    expect(PREVIEW_CSS).toContain("max-width: var(--receipt-content-width, 202mm)");
    expect(PREVIEW_CSS).toContain(".receipt-preview .customer-header, .receipt-preview .customer-title");
    expect(PREVIEW_CSS).toContain(".receipt-preview .customer-footer");
    expect(PREVIEW_CSS).toContain(".receipt-preview .bill-office-copy");
  });

  it("uses tenant paper dimensions for the preview and print page", () => {
    const html = receiptHtml({ ...bill, receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });
    const css = receiptPrintCss(html);

    expect(html).toContain('data-paper-width-mm="250"');
    expect(html).toContain("--receipt-content-width:242mm");
    expect(css).toContain("size: 250mm 100mm");
    expect(css).toContain("width: 242mm; height: 92mm; max-width: 242mm");
  });

  it("prints two office stubs and a customer copy with the bill details", () => {
    const html = receiptHtml({
      ...bill,
      number: 1752,
      kwh: 685,
      client: { name: "George", family: "Mother", code: "060069", address: "Doctor 3", building: "7", street: "George Mother" },
    }, "Hagop Generators", "operational");

    expect(html.match(/class="bill-office-copy/g)).toHaveLength(2);
    expect(html).toContain("نسخة المكتب");
    expect(html).toContain("نسخة الحساب");
    expect(html).toContain("نسخة المشترك");
    expect(html).toContain("060069");
    expect(html).toContain("1752");
    expect(html).toContain("685");
    expect(html).toContain("Hagop Generators");
  });

  it("prints TV and Internet cable snapshots with their unit rate and quantity", () => {
    const html = receiptHtml({
      ...bill,
      currency: "USD",
      lines: [
        { key: "tv:TV001", label: "TV cable TV001", unitPrice: 1200, quantity: 1, amount: 1200 },
        { key: "internet:INT001", label: "Internet INT001 — Fiber 100GB (100 GB)", unitPrice: 5000, quantity: 1, amount: 5000 },
      ],
      total: 6200,
      paidAmount: 0,
      dueAmount: 6200,
    }, "Tenant", "operational");

    expect(html).toContain("TV cable TV001");
    expect(html).toContain("Internet INT001 — Fiber 100GB (100 GB)");
    expect(html).toContain("12.00 USD");
    expect(html).toContain("50.00 USD");
    expect(html).toContain("سعر الوحدة");
    expect(html).toContain("العدد");
  });

  it("marks a voided bill cancelled even if its remaining due is zero", () => {
    const html = receiptHtml({ ...bill, status: "void", paidAmount: 0, dueAmount: 0 }, "Tenant", "operational");
    expect(html).toContain("CANCELLED");
    expect(html).not.toContain("PAID IN FULL");
  });

  it("shows prior collections and the office adjustment separately on a settled bill", () => {
    const html = receiptHtml({
      ...bill,
      total: 600,
      paidAmount: 600,
      dueAmount: 0,
      paymentHistory: [
        { createdAt: 1_760_000_000_000, amount: 300, currency: "USD", method: "Cash", source: "collection" },
        { createdAt: 1_760_000_100_000, amount: 300, currency: "USD", method: "Cash", source: "office_adjustment" },
      ],
      approvedPaymentCount: 2,
    }, "Tenant", "operational");

    expect(html).toContain("Payment history");
    expect(html).toContain("Collection");
    expect(html).toContain("Office adjustment");
    expect(html.match(/3\.00 USD/g)).toHaveLength(2);
    expect(html).toContain("6.00 USD");
    expect(html).toContain("PAID IN FULL");
  });

  it("labels a truncated payment history instead of implying it is complete", () => {
    const html = receiptHtml({
      ...bill,
      paymentHistory: [{ createdAt: 1_760_000_000_000, amount: 1, currency: "USD", source: "collection" }],
      approvedPaymentCount: 101,
      paymentHistoryTruncated: true,
    }, "Tenant", "operational");
    expect(html).toContain("Showing the latest 1 of 101 approved payments.");
  });

  it("fits the latest three payments on the fixed-size statement and labels the truncation", () => {
    const html = receiptHtml({
      ...bill,
      paymentHistory: [1, 2, 3, 4].map((number) => ({
        createdAt: 1_760_000_000_000 + number,
        amount: 100,
        currency: "USD",
        method: `Method ${number}`,
        source: "collection" as const,
      })),
      approvedPaymentCount: 4,
    }, "Tenant", "operational");

    expect(html).not.toContain("Method 1");
    expect(html).toContain("Method 2");
    expect(html).toContain("Method 4");
    expect(html).toContain("Showing the latest 3 of 4 approved payments.");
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
