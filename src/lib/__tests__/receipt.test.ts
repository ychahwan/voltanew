import { describe, expect, it } from "vitest";
import {
  paymentReceiptHtml,
  PREVIEW_CSS,
  PRINT_CSS,
  receiptPrintCss,
  receiptHtml,
  subscriberBarcodeSvg,
  type ReceiptBill,
} from "../receipt";

const base: ReceiptBill = {
  _id: "bill-a", year: 2026, month: 11, currency: "LBP",
  lines: [], total: 0, totalUsd: 0, usdToLbpRate: 89_700, status: "open",
  paidAmount: 0, dueAmount: 0, client: {
    name: "George", family: "Mother", code: "CL-000001", address: "Doctor 3",
    building: "7", street: "George Mother", balanceDue: 42_000_000,
  }, tenantName: "Hagop Generators", stationStatus: "operational",
  businessPhoneNumbers: ["+961 1 234 567", "+961 3 456 789"],
  zone: "North", createdAt: Date.UTC(2026, 10, 30, 9),
};

const line = (key: string, label: string, amount: number) => ({
  key, label, unitPrice: amount, quantity: 1, amount, sourceCurrency: "LBP",
});

describe("bill statement layout", () => {
  it.each([
    ["all services", [line("sw:SW1:kwh", "Electricity", 100_000), line("internet:IN1", "Internet", 20_000), line("tv:TV1", "Dish", 30_000)], ["مولد كهربائي", "إنترنت", "دش"], true],
    ["electricity only", [line("sw:SW1:kwh", "Electricity", 100_000)], ["مولد كهربائي"], true],
    ["internet only", [line("internet:IN1", "Internet", 20_000)], ["إنترنت"], false],
    ["dish only", [line("tv:TV1", "Dish", 30_000)], ["دش"], false],
  ])("renders %s as two conditional copies", (_name, lines, services, hasElectricity) => {
    const total = (lines as ReceiptBill["lines"]).reduce((sum, item) => sum + item.amount, 0);
    const html = receiptHtml({ ...base, lines: lines as ReceiptBill["lines"], total, totalUsd: 100 });

    expect(html.match(/class="statement-main"/g)).toHaveLength(1);
    expect(html.match(/class="statement-office"/g)).toHaveLength(1);
    expect(html.match(/class="subscriber-barcode"/g)).toHaveLength(2);
    for (const service of services as string[]) expect(html).toContain(service);
    expect(html.includes("has-electricity")).toBe(hasElectricity);
    expect(html.includes("عداد سابق")).toBe(hasElectricity);
    expect(html.includes("عداد حالي")).toBe(hasElectricity);
    expect(html.includes("مصروف")).toBe(hasElectricity);
    expect(html.includes("عداد رقم")).toBe(hasElectricity);
    expect(html.includes("العلبة")).toBe(hasElectricity);
    expect(html.includes("أمبير")).toBe(hasElectricity);
    expect(html).toContain("مجموع الإيصال");
    expect(html).toContain("رصيد حالي");
  });

  it("uses the client balance, tenant phones, Arabic words, LBP/USD and DD/MM/YYYY", () => {
    const html = receiptHtml({
      ...base,
      lines: [line("internet:IN1", "Internet", 315_400_000)],
      total: 315_400_000,
      totalUsd: 3_516,
    });

    expect(html).toContain("+961 1 234 567");
    expect(html).toContain("+961 3 456 789");
    expect(html).toContain("3,154,000 ل.ل");
    expect(html).toContain("$35.16");
    expect(html).toContain("420,000 ل.ل");
    expect(html).toContain("30/11/2026");
    expect(html).toContain("ثلاثة ملايين و مئة و أربعة و خمسون ألف");
  });

  it("emits a scannable Code 39 barcode for subscriber codes and escapes fallback text", () => {
    expect(subscriberBarcodeSvg("CL-000001")).toContain("<svg class=\"subscriber-barcode\"");
    expect(subscriberBarcodeSvg("<unknown>")).toContain("&lt;unknown&gt;");
  });

  it("keeps tenant paper size for print and uses the same statement rules in preview", () => {
    const html = receiptHtml({ ...base, receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });
    const css = receiptPrintCss(html);

    expect(html).toContain('data-paper-width-mm="250"');
    expect(html).toContain("--receipt-page-width:250mm;--receipt-page-height:100mm");
    expect(css).toContain("size: 250mm 100mm");
    expect(css).toContain("width: 242mm; height: 92mm; max-width: 242mm");
    expect(PRINT_CSS).toContain("grid-template-columns: minmax(0, 3fr) minmax(0, 1fr)");
    expect(PREVIEW_CSS).toContain(".receipt-preview .statement-office");
    expect(PREVIEW_CSS).toContain("width: var(--receipt-page-width, 210mm)");
    expect(PREVIEW_CSS).toContain("height: var(--receipt-page-height, 98mm)");
    expect(PREVIEW_CSS).toContain("max-width: none");
    expect(PREVIEW_CSS).toContain("padding: 4mm; overflow: hidden");
    expect(PREVIEW_CSS).toContain("overflow-wrap: anywhere");
  });

  it("keeps partial collection receipts separate from bill statements", () => {
    const html = paymentReceiptHtml({
      paymentId: "payment-a", billId: "bill-a", year: 2026, month: 11,
      currency: "USD", clientName: "Ada", clientCode: "A", clientAddress: "Street",
      tenantName: "Tenant", stationStatus: "operational", total: 1000,
      paidBefore: 0, amountReceived: 400, remainingDue: 600, method: "Cash",
    });
    expect(html).toContain("payment-a");
    expect(html).toContain("Pending approval");
    expect(html).toContain("Balance if this collection is approved");
  });
});
