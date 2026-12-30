import { fmtBillMoney, fmtMoney, periodLabel } from "./format";
import { normalizeReceiptPaperSize } from "./receipt-layout";

/**
 * Shared receipt rendering for the bill popup and the standalone print page.
 * The HTML is injected with dangerouslySetInnerHTML / iframe documents, so
 * every interpolated value goes through esc().
 */
export interface ReceiptBill {
  _id: string;
  year: number;
  month: number;
  /** government-shared sequential bill number, when assigned */
  number?: number;
  currency: string;
  lines: { key: string; label: string; unitPrice: number; quantity: number; amount: number; unitPriceUsd?: number; amountUsd?: number }[];
  total: number;
  totalUsd?: number;
  usdToLbpRate?: number;
  displayCurrency?: "USD" | "LBP";
  kwh?: number;
  status: string;
  /** payment deadline (ms epoch), when known */
  dueDate?: number;
  paidAmount: number;
  dueAmount: number;
  paymentHistory?: {
    createdAt: number;
    amount: number;
    currency: string;
    method?: string;
    source: "collection" | "office_adjustment";
  }[];
  approvedPaymentCount?: number;
  paymentHistoryTruncated?: boolean;
  client: {
    name: string;
    family?: string;
    code: string;
    address: string;
    building?: string;
    street?: string;
  } | null;
  tenantName: string;
  stationStatus: string | null;
  receiptPaperWidthMm?: number;
  receiptPaperHeightMm?: number;
}

/** Escape user text for safe HTML interpolation. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

function money(cents: number, currency: string): string {
  return fmtMoney(cents, currency);
}

export function receiptHtml(
  b: ReceiptBill,
  tenant = b.tenantName,
  station = b.stationStatus ?? "operational",
): string {
  const paperSize = normalizeReceiptPaperSize(b.receiptPaperWidthMm, b.receiptPaperHeightMm);
  const billMoney = (amount: number, usdAmount?: number) => {
    const formatted = fmtBillMoney(
      amount,
      b.currency,
      b.usdToLbpRate,
      b.displayCurrency ?? "LBP",
      usdAmount,
    ).split(" · ");
    return formatted.length === 2
      ? `<span class="money-pair"><span>${esc(formatted[0])}</span><span class="money-secondary">${esc(formatted[1])}</span></span>`
      : esc(formatted[0]);
  };
  const statementPayments = (b.paymentHistory ?? []).slice(-3);
  const paymentRows = statementPayments
    .map(
      (payment) => `
      <tr>
        <td>${new Date(payment.createdAt).toLocaleDateString()}</td>
        <td>${payment.source === "office_adjustment" ? "Office adjustment" : "Collection"}</td>
        <td>${esc(payment.method ?? "—")}</td>
        <td class="r">${money(payment.amount, payment.currency || b.currency)}</td>
      </tr>`,
    )
    .join("");
  const paymentHistory = paymentRows
    ? `<section class="payment-history">
        <h3>Payment history</h3>
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Method</th><th class="r">Amount</th></tr></thead>
          <tbody>${paymentRows}</tbody>
        </table>
        ${b.paymentHistoryTruncated || statementPayments.length < (b.paymentHistory?.length ?? 0) ? `<p class="muted">Showing the latest ${statementPayments.length} of ${b.approvedPaymentCount ?? b.paymentHistory?.length ?? 0} approved payments.</p>` : ""}
      </section>`
    : "";

  const arabicMonths = [
    "كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران",
    "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول",
  ];
  const period = `${arabicMonths[b.month - 1] ?? periodLabel(b.year, b.month)} ${b.year}`;
  const accountCode = b.client?.code ?? "—";
  const clientName = [b.client?.name, b.client?.family].filter(Boolean).join(" ") || "—";
  const billNumber = b.number !== undefined ? `#${b.number}` : b._id.slice(-8).toUpperCase();
  // shortcut: barcode bars are visual only; use a barcode encoder when scanning is required.
  const barcode = `<div class="bill-barcode" aria-hidden="true"></div>`;
  const unitMoney = (amount: number) => esc(money(amount, b.currency));
  const officeLines = b.lines
    .map((line) => `<div class="office-line"><span class="office-line-label">${esc(line.label)}</span><span class="office-line-values"><small>${unitMoney(line.unitPrice)} × ${line.quantity}</small><strong>${billMoney(line.amount, line.amountUsd)}</strong></span></div>`)
    .join("");
  const mainLines = b.lines
    .map((line) => `<tr><td>${esc(line.label)}</td><td class="r">${unitMoney(line.unitPrice)}</td><td class="r">${line.quantity}</td><td class="r">${billMoney(line.amount, line.amountUsd)}</td></tr>`)
    .join("");
  const amountStatus = b.status === "void"
    ? "ملغاة / CANCELLED"
    : b.dueAmount > 0
      ? "الرصيد المتبقي / Remaining due"
      : b.paidAmount >= b.total && b.total > 0
        ? "مدفوع بالكامل / PAID IN FULL"
        : "لا يوجد رصيد / No balance due";

  return `
  <article class="receipt utility-bill" lang="ar" data-station="${esc(station)}" data-paper-width-mm="${paperSize.widthMm}" data-paper-height-mm="${paperSize.heightMm}" style="--receipt-content-width:${paperSize.widthMm - 8}mm;--receipt-content-height:${paperSize.heightMm - 8}mm;--receipt-ratio-width:${paperSize.widthMm - 8};--receipt-ratio-height:${paperSize.heightMm - 8}">
    <section class="bill-office-copy bill-office-summary" dir="rtl">
      <p class="copy-label">نسخة المكتب</p>
      ${barcode}
      <strong class="account-code">${esc(accountCode)}</strong>
      <p class="muted">فاتورة شهر ${esc(period)}</p>
      <div class="stub-name">${esc(clientName)}</div>
      <div class="stub-readings"><span>الاستهلاك (ك.و.س)</span><strong>${b.kwh === undefined ? "—" : b.kwh.toLocaleString("en-US")}</strong></div>
      <div class="stub-totals">
        <p><span>المجموع</span><strong>${billMoney(b.total, b.totalUsd)}</strong></p>
        <p><span>المدفوع</span><strong>${billMoney(b.paidAmount)}</strong></p>
        <p><span>الرصيد الحالي</span><strong>${billMoney(b.dueAmount)}</strong></p>
      </div>
      <p class="muted stub-number">رقم الفاتورة: ${esc(billNumber)}</p>
    </section>

    <section class="bill-office-copy bill-office-detail" dir="rtl">
      <p class="copy-label">نسخة الحساب</p>
      <div class="stub-field"><span>رقم الفاتورة</span><strong>${esc(billNumber)}</strong></div>
      <div class="stub-field"><span>رقم المشترك</span><strong>${esc(accountCode)}</strong></div>
      <div class="stub-field"><span>عن شهر</span><strong>${esc(period)}</strong></div>
      <div class="stub-readings"><span>الاستهلاك (ك.و.س)</span><strong>${b.kwh === undefined ? "—" : b.kwh.toLocaleString("en-US")}</strong></div>
      <div class="office-lines">${officeLines || `<p class="muted">لا توجد تفاصيل إضافية</p>`}</div>
      <div class="stub-total"><span>مجموع الإيصال</span><strong>${billMoney(b.total, b.totalUsd)}</strong></div>
      <div class="stub-total"><span>الرصيد الحالي</span><strong>${billMoney(b.dueAmount)}</strong></div>
    </section>

    <section class="bill-customer-copy" dir="rtl">
      <header class="customer-header">
        <h1>${esc(tenant)}</h1>
        <div class="copy-label">نسخة المشترك · Bill statement</div>
      </header>
      <div class="customer-title">
        <div><strong>إيصال اشتراك مولد كهربائي</strong><span class="muted">عن شهر: ${esc(period)}</span></div>
        <div class="bill-number-box"><span>رقم الفاتورة</span><strong class="mono">${esc(billNumber)}</strong></div>
      </div>
      <div class="customer-code-row"><span>رقم المشترك: <strong>${esc(accountCode)}</strong></span>${barcode}</div>
      <div class="customer-meta">
        <p><span>المشترك:</span> <strong>${esc(clientName)}</strong></p>
        <p><span>المنطقة:</span> ${esc(b.client?.address ?? "—")}</p>
        <p><span>العنوان:</span> ${esc([b.client?.building, b.client?.street].filter(Boolean).join(" · ") || "—")}</p>
      </div>
      <table class="receipt-lines">
        <thead><tr><th>البيان / الخدمة</th><th class="r">سعر الوحدة</th><th class="r">العدد</th><th class="r">القيمة</th></tr></thead>
        <tbody>${mainLines}</tbody>
        <tfoot>
          <tr class="total"><td colspan="3">مجموع الإيصال / Total</td><td class="r">${billMoney(b.total, b.totalUsd)}</td></tr>
          ${b.lines.some((l) => l.key === "vat") ? `<tr class="vat-note"><td colspan="4">VAT / TVA included in total</td></tr>` : ""}
        </tfoot>
      </table>
      <div class="customer-balance">
        <p><span>المدفوع / Paid</span><strong>${billMoney(b.paidAmount)}</strong></p>
        <p><span>${esc(amountStatus)}</span><strong>${billMoney(b.dueAmount)}</strong></p>
      </div>
      ${paymentHistory}
      <footer class="customer-footer">
        <div class="stamp-box" aria-hidden="true"></div>
        <div class="footer-meta">
          ${b.usdToLbpRate ? `<p>Rate used: 1 USD = ${b.usdToLbpRate.toLocaleString("en-US")} LBP</p>` : ""}
          <p>تاريخ الإصدار: ${new Date().toLocaleDateString("en-GB")}</p>
        </div>
      </footer>
    </section>
  </article>`;
}

/**
 * Payment receipt for a PARTIAL collection — prints just what was received on
 * the visit, plus the bill's remaining balance. Used by the collect dialog.
 */
export function paymentReceiptHtml(opts: {
  paymentId: string;
  billId: string;
  year: number;
  month: number;
  currency: string;
  clientName: string;
  clientCode: string;
  clientAddress: string;
  tenantName: string;
  stationStatus: string;
  total: number;
  paidBefore: number;
  amountReceived: number;
  remainingDue: number;
  method: string;
}): string {
  const o = opts;
  return `
  <div class="receipt">
    <header>
      <h1>${esc(o.tenantName)}</h1>
      <p class="muted">Collection acknowledgement · Pending approval · Station status: ${esc(o.stationStatus)}</p>
      <h2>Collection receipt — ${esc(periodLabel(o.year, o.month))}</h2>
    </header>
    <section class="meta">
      <div>
        <p><strong>${esc(o.clientName)}</strong></p>
        <p class="muted">Client code: ${esc(o.clientCode)}</p>
        <p class="muted">${esc(o.clientAddress)}</p>
      </div>
      <div class="r">
        <p class="muted">Collection ID</p>
        <p class="mono">${esc(o.paymentId)}</p>
        <p class="muted">Against bill ${esc(o.billId.slice(-8).toUpperCase())}</p>
        <p class="muted">${new Date().toLocaleString()}</p>
      </div>
    </section>
    <table>
      <tfoot>
        <tr><td colspan="2">Bill total</td><td class="r">${money(o.total, o.currency)}</td></tr>
        <tr><td colspan="2">Paid on previous visits</td><td class="r">${money(o.paidBefore, o.currency)}</td></tr>
        <tr class="total"><td colspan="2">Amount received now</td><td class="r">${money(o.amountReceived, o.currency)}</td></tr>
        <tr><td colspan="2">Method</td><td class="r">${esc(o.method)}</td></tr>
        <tr><td colspan="2">Balance if this collection is approved</td><td class="r">${money(o.remainingDue, o.currency)}</td></tr>
      </tfoot>
    </table>
    <p class="foot muted">Collection recorded and awaiting approval. Approved account balance has not changed yet.</p>
  </div>`;
}

export const PRINT_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #17212b; background: #eef2f5; padding: 12px 8px; }
  .receipt { background: #fff; width: 100%; max-width: 210mm; margin: 0 auto 16px; padding: 4mm; border: 1px solid #d9e0e6; box-shadow: 0 2px 10px rgba(25,42,58,.08); }
  h1 { font-size: 16px; line-height: 1.15; letter-spacing: -.02em; color: #102a43; }
  h2 { font-size: 13px; line-height: 1.2; margin-top: 1px; font-weight: 650; color: #102a43; }
  .muted { color: #52616f; font-size: 9px; line-height: 1.25; }
  .r { text-align: right; }
  .money-pair { display: inline-grid; justify-items: end; gap: 0; line-height: 1.05; white-space: nowrap; }
  .money-secondary { color: #52616f; font-size: 8px; font-weight: 400; }
  .mono { font-family: ui-monospace, monospace; font-size: 10px; }
  .receipt-header { border-bottom: 1.5px solid #1c5d79; padding-bottom: 3px; margin-bottom: 4px; }
  .receipt-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-top: 2px; }
  .receipt-number { display: grid; gap: 0; text-align: right; }
  .receipt-rate { margin-top: 1px; }
  .payment-history { margin-top: 5px; }
  .payment-history h3 { margin-bottom: 2px; font-size: 9px; color: #102a43; }
  .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; font-size: 9px; line-height: 1.25; margin-bottom: 3px; }
  .bill-to { min-width: 0; flex: 1 1 55%; overflow-wrap: anywhere; }
  .bill-dates { flex: 1 1 30%; }
  .eyebrow { margin-bottom: 0; color: #52616f; font-size: 8px; line-height: 1.2; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9px; line-height: 1.2; }
  th { text-align: left; border-bottom: 1px solid #cbd5df; padding: 2px 3px; font-size: 8px; line-height: 1.2; text-transform: uppercase; letter-spacing: .04em; color: #405261; }
  td { padding: 2px 3px; border-bottom: 1px solid #e8edf1; overflow-wrap: anywhere; }
  tfoot td { font-weight: 500; }
  .total td { font-weight: 700; font-size: 10px; border-top: 1.5px solid #1c5d79; color: #102a43; }
  .paid td { color: #075e45; font-weight: 700; letter-spacing: .05em; text-align: center; background: #edf8f3; }
  .vat-note td { color: #52525b; font-size: 9px; font-style: italic; border-bottom: none; }
  .foot { margin-top: 4px; text-align: center; }
  .utility-bill { display: grid; grid-template-columns: 18% 27% minmax(0, 55%); gap: 0; direction: ltr; height: 90mm; overflow: hidden; color: #17212b; }
  .utility-bill > section { min-width: 0; height: 100%; padding: 2mm; overflow: hidden; }
  .bill-office-copy { border-right: 1px dashed #6b7280; font-size: 7px; line-height: 1.25; }
  .bill-office-summary { display: flex; flex-direction: column; align-items: center; text-align: center; }
  .bill-office-detail { display: flex; flex-direction: column; }
  .copy-label { font-size: 8px; font-weight: 700; text-align: center; }
  .bill-barcode { height: 8mm; width: 100%; margin: 1mm 0; background: repeating-linear-gradient(90deg, #17212b 0 1px, #fff 1px 2px, #17212b 2px 4px, #fff 4px 5px, #17212b 5px 6px, #fff 6px 8px); }
  .account-code { padding: 1px 4px; border: 1px solid #aeb8c2; font-size: 11px; line-height: 1.2; }
  .stub-name { width: 100%; margin: 2mm 0; padding: 2mm 1mm; border: 1px solid #aeb8c2; font-size: 8px; font-weight: 700; overflow-wrap: anywhere; }
  .stub-readings, .stub-field, .stub-total, .office-line { display: flex; align-items: center; justify-content: space-between; gap: 1mm; padding: 1.2mm 0; border-bottom: 1px solid #cbd5df; }
  .stub-readings strong, .stub-field strong, .stub-total strong, .office-line strong { text-align: right; }
  .stub-totals { width: 100%; margin-top: auto; }
  .stub-totals p { display: flex; justify-content: space-between; gap: 1mm; padding: 1mm 0; border-bottom: 1px solid #cbd5df; }
  .stub-number { margin-top: 1mm; }
  .stub-field { min-height: 8mm; border: 1px solid #cbd5df; padding: 1mm; }
  .office-lines { margin: 1mm 0; }
  .office-line { display: grid; gap: .5mm; padding: 1mm 0; }
  .office-line-label { overflow-wrap: anywhere; }
  .office-line-values { display: flex; justify-content: space-between; gap: 1mm; align-items: baseline; }
  .office-line-values small { font-size: 5px; }
  .bill-office-detail .stub-total { margin-top: 1mm; }
  .bill-customer-copy { display: flex; flex-direction: column; gap: .5mm; min-width: 0; overflow-wrap: anywhere; direction: rtl; text-align: right; padding: 1mm 2mm !important; font-size: 7px; line-height: 1.05; }
  .customer-header, .customer-title, .customer-code-row, .customer-footer { display: flex; align-items: center; justify-content: space-between; gap: 2mm; }
  .customer-header { padding-bottom: 1mm; border-bottom: 1px solid #17212b; }
  .customer-header h1 { min-width: 0; max-width: 55%; overflow-wrap: anywhere; font-size: 10px; }
  .customer-header .copy-label { max-width: 45%; overflow-wrap: anywhere; }
  .customer-header .muted { font-size: 6px; }
  .customer-title { min-width: 0; gap: 1mm; padding: .5mm 0; border-bottom: 1px solid #cbd5df; }
  .customer-title > div:first-child { display: grid; flex: 1; min-width: 0; gap: .5mm; overflow-wrap: anywhere; }
  .bill-number-box { display: grid; flex: 0 0 20mm; gap: .5mm; min-width: 0; padding: .5mm; border: 1px solid #aeb8c2; text-align: center; }
  .bill-number-box strong { font-size: 10px; }
  .customer-code-row { min-width: 0; justify-content: flex-start; gap: 2mm; }
  .customer-code-row > span { min-width: 0; overflow-wrap: anywhere; }
  .customer-code-row .bill-barcode { width: 34mm; height: 5mm; margin: 0; }
  .customer-meta { display: grid; grid-template-columns: 1fr 1fr; gap: .5mm 1mm; font-size: 6px; }
  .customer-meta p { overflow-wrap: anywhere; }
  .receipt-lines { font-size: 7px; line-height: 1.1; }
  .receipt-lines th { padding: 1mm; font-size: 6px; }
  .receipt-lines td { padding: 1mm; }
  .utility-bill .receipt-lines th:nth-child(1) { width: 42%; }
  .utility-bill .receipt-lines th:nth-child(2) { width: 22%; }
  .utility-bill .receipt-lines th:nth-child(3) { width: 8%; }
  .utility-bill .receipt-lines th:nth-child(4) { width: 28%; }
  .utility-bill .receipt-lines .total td { font-size: 8px; }
  .customer-balance { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; }
  .customer-balance p { display: grid; gap: .5mm; }
  .customer-balance strong { text-align: right; }
  .utility-bill .money-pair { gap: 0; }
  .utility-bill .money-secondary { font-size: 6px; }
  .utility-bill .payment-history { margin-top: 0; }
  .utility-bill .payment-history h3 { font-size: 7px; }
  .utility-bill .payment-history table { font-size: 6px; }
  .utility-bill .payment-history th { font-size: 5px; padding: .5mm; }
  .utility-bill .payment-history td { padding: .5mm; }
  .customer-footer { min-width: 0; margin-top: .5mm; min-height: 7mm; align-items: flex-end; }
  .stamp-box { flex: 0 0 22mm; width: 22mm; height: 7mm; border: 1px solid #17212b; }
  .footer-meta { flex: 1; min-width: 0; overflow-wrap: anywhere; text-align: right; font-size: 5px; }
  .utility-bill .foot { margin-top: 0; font-size: 5px; }
  .receipt-header, .meta, .receipt-lines tr, .payment-history { break-inside: avoid; }
  .receipt-lines th:nth-child(1) { width: 36%; }
  .receipt-lines th:nth-child(2) { width: 27%; }
  .receipt-lines th:nth-child(3) { width: 8%; }
  .receipt-lines th:nth-child(4) { width: 29%; }
  .payment-history table { font-size: 8px; }
  .payment-history th { font-size: 7px; }
  @media print {
    @page { size: 210mm 98mm; margin: 4mm; }
    body { background: #fff; padding: 0; }
    .receipt { width: 100%; max-width: none; border: none; box-shadow: none; margin: 0; padding: 0; }
    article.receipt.utility-bill { display: grid; width: 202mm; height: 90mm; max-width: 202mm; border: 1px solid #8b9298; padding: 0; }
    .receipt + .receipt { break-before: page; page-break-before: always; }
  }
`;

export function receiptPaperSizeFromHtml(html: string) {
  const width = Number(html.match(/data-paper-width-mm="(\d+)"/)?.[1]);
  const height = Number(html.match(/data-paper-height-mm="(\d+)"/)?.[1]);
  return normalizeReceiptPaperSize(width || undefined, height || undefined);
}

/** Apply the tenant's paper size to the shared statement print stylesheet. */
export function receiptPrintCss(html: string): string {
  const paperSize = receiptPaperSizeFromHtml(html);
  return PRINT_CSS
    .replace("size: 210mm 98mm", `size: ${paperSize.widthMm}mm ${paperSize.heightMm}mm`)
    .replace(/202mm/g, `${paperSize.widthMm - 8}mm`)
    .replace(/90mm/g, `${paperSize.heightMm - 8}mm`);
}

/**
 * Popup-preview variant of the print CSS, scoped under `.receipt-preview`
 * so it can't leak into the host app (no body rules).
 */
export const PREVIEW_CSS = `
  .receipt-preview { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #17212b; }
  .receipt-preview .receipt { background: #fff; width: 100%; max-width: 202mm; margin: 0 auto 16px; padding: 9mm; border: 1px solid #d9e0e6; box-shadow: 0 2px 10px rgba(25,42,58,.08); font-size: 12px; }
  .receipt-preview article.receipt.utility-bill { display: grid; grid-template-columns: 18% 27% minmax(0, 55%); width: 100%; max-width: var(--receipt-content-width, 202mm); height: auto; min-height: 0; aspect-ratio: var(--receipt-ratio-width, 202) / var(--receipt-ratio-height, 90); padding: 0; overflow: hidden; }
  .receipt-preview .utility-bill > section { min-width: 0; min-height: 0; height: 100%; padding: 2mm; overflow: hidden; }
  .receipt-preview .bill-office-copy { border-right: 1px dashed #6b7280; font-size: 7px; line-height: 1.25; }
  .receipt-preview .bill-office-summary { display: flex; flex-direction: column; align-items: center; text-align: center; }
  .receipt-preview .bill-office-detail { display: flex; flex-direction: column; }
  .receipt-preview .copy-label { font-size: 8px; font-weight: 700; text-align: center; }
  .receipt-preview .bill-barcode { height: 8mm; width: 100%; margin: 1mm 0; background: repeating-linear-gradient(90deg, #17212b 0 1px, #fff 1px 2px, #17212b 2px 4px, #fff 4px 5px, #17212b 5px 6px, #fff 6px 8px); }
  .receipt-preview .account-code { padding: 1px 4px; border: 1px solid #aeb8c2; font-size: 11px; line-height: 1.2; }
  .receipt-preview .stub-name { width: 100%; margin: 2mm 0; padding: 2mm 1mm; border: 1px solid #aeb8c2; font-size: 8px; font-weight: 700; overflow-wrap: anywhere; }
  .receipt-preview .stub-readings, .receipt-preview .stub-field, .receipt-preview .stub-total, .receipt-preview .office-line { display: flex; align-items: center; justify-content: space-between; gap: 1mm; padding: 1.2mm 0; border-bottom: 1px solid #cbd5df; }
  .receipt-preview .stub-readings strong, .receipt-preview .stub-field strong, .receipt-preview .stub-total strong, .receipt-preview .office-line strong { text-align: right; }
  .receipt-preview .stub-totals { width: 100%; margin-top: auto; }
  .receipt-preview .stub-totals p { display: flex; justify-content: space-between; gap: 1mm; padding: 1mm 0; border-bottom: 1px solid #cbd5df; }
  .receipt-preview .stub-number { margin-top: 1mm; }
  .receipt-preview .stub-field { min-height: 8mm; border: 1px solid #cbd5df; padding: 1mm; }
  .receipt-preview .office-lines { margin: 1mm 0; }
  .receipt-preview .office-line { display: grid; gap: .5mm; padding: 1mm 0; }
  .receipt-preview .office-line-label { overflow-wrap: anywhere; }
  .receipt-preview .office-line-values { display: flex; justify-content: space-between; gap: 1mm; align-items: baseline; }
  .receipt-preview .office-line-values small { font-size: 5px; }
  .receipt-preview .bill-office-detail .stub-total { margin-top: 1mm; }
  .receipt-preview .bill-customer-copy { display: flex; flex-direction: column; gap: .5mm; min-width: 0; overflow-wrap: anywhere; direction: rtl; text-align: right; padding: 1mm 2mm !important; font-size: 7px; line-height: 1.05; }
  .receipt-preview .customer-header, .receipt-preview .customer-title, .receipt-preview .customer-code-row, .receipt-preview .customer-footer { display: flex; align-items: center; justify-content: space-between; gap: 2mm; }
  .receipt-preview .customer-header { padding-bottom: 1mm; border-bottom: 1px solid #17212b; }
  .receipt-preview .customer-header h1 { min-width: 0; max-width: 55%; overflow-wrap: anywhere; font-size: 10px; }
  .receipt-preview .customer-header .copy-label { max-width: 45%; overflow-wrap: anywhere; }
  .receipt-preview .customer-header .muted { font-size: 6px; }
  .receipt-preview .customer-title { min-width: 0; gap: 1mm; padding: .5mm 0; border-bottom: 1px solid #cbd5df; }
  .receipt-preview .customer-title > div:first-child { display: grid; flex: 1; min-width: 0; gap: .5mm; overflow-wrap: anywhere; }
  .receipt-preview .bill-number-box { display: grid; flex: 0 0 20mm; gap: .5mm; min-width: 0; padding: .5mm; border: 1px solid #aeb8c2; text-align: center; }
  .receipt-preview .bill-number-box strong { font-size: 10px; }
  .receipt-preview .customer-code-row { min-width: 0; justify-content: flex-start; gap: 2mm; }
  .receipt-preview .customer-code-row > span { min-width: 0; overflow-wrap: anywhere; }
  .receipt-preview .customer-code-row .bill-barcode { width: 34mm; height: 5mm; margin: 0; }
  .receipt-preview .customer-meta { display: grid; grid-template-columns: 1fr 1fr; gap: .5mm 1mm; font-size: 6px; }
  .receipt-preview .customer-meta p { overflow-wrap: anywhere; }
  .receipt-preview .bill-customer-copy .muted { font-size: 6px; }
  .receipt-preview .receipt-lines { font-size: 7px; line-height: 1.1; }
  .receipt-preview .receipt-lines th { font-size: 6px; }
  .receipt-preview .receipt-lines td { padding: .7mm; }
  .receipt-preview .utility-bill .receipt-lines th:nth-child(1) { width: 42%; }
  .receipt-preview .utility-bill .receipt-lines th:nth-child(2) { width: 22%; }
  .receipt-preview .utility-bill .receipt-lines th:nth-child(3) { width: 8%; }
  .receipt-preview .utility-bill .receipt-lines th:nth-child(4) { width: 28%; }
  .receipt-preview .utility-bill .receipt-lines .total td { font-size: 8px; }
  .receipt-preview .customer-balance { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm; font-size: 6px; }
  .receipt-preview .customer-balance p { display: grid; gap: .5mm; }
  .receipt-preview .customer-balance strong { text-align: right; }
  .receipt-preview .utility-bill .payment-history table { font-size: 7px; }
  .receipt-preview .utility-bill .payment-history th { font-size: 6px; }
  .receipt-preview .utility-bill .payment-history { margin-top: 1mm; }
  .receipt-preview .utility-bill .money-secondary { font-size: 7px; }
  .receipt-preview .utility-bill .money-pair { gap: 0; }
  .receipt-preview .customer-footer { min-width: 0; margin-top: .5mm; min-height: 7mm; align-items: flex-end; }
  .receipt-preview .stamp-box { flex: 0 0 22mm; width: 22mm; height: 7mm; border: 1px solid #17212b; }
  .receipt-preview .footer-meta { flex: 1; min-width: 0; overflow-wrap: anywhere; text-align: right; font-size: 5px; }
  .receipt-preview h1 { font-size: 20px; letter-spacing: -.02em; color: #102a43; }
  .receipt-preview h2 { font-size: 15px; margin-top: 3px; font-weight: 650; color: #102a43; }
  .receipt-preview .muted { color: #52616f; font-size: 11px; }
  .receipt-preview .r { text-align: right; }
  .receipt-preview .money-pair { display: inline-grid; justify-items: end; gap: 1px; line-height: 1.15; white-space: nowrap; }
  .receipt-preview .money-secondary { color: #52616f; font-size: 9px; font-weight: 400; }
  .receipt-preview .mono { font-family: ui-monospace, monospace; font-size: 12px; }
  .receipt-preview .receipt-header { border-bottom: 2px solid #1c5d79; padding-bottom: 8px; margin-bottom: 10px; }
  .receipt-preview .receipt-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-top: 5px; }
  .receipt-preview .receipt-number { display: grid; gap: 2px; text-align: right; }
  .receipt-preview .receipt-rate { margin-top: 5px; }
  .receipt-preview .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; margin-bottom: 10px; }
  .receipt-preview .bill-to { min-width: 0; flex: 1 1 55%; overflow-wrap: anywhere; }
  .receipt-preview .bill-dates { flex: 1 1 30%; }
  .receipt-preview .eyebrow { margin-bottom: 2px; color: #52616f; font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
  .receipt-preview table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 10px; }
  .receipt-preview th { text-align: left; border-bottom: 1px solid #cbd5df; padding: 5px 3px; font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #405261; }
  .receipt-preview td { padding: 5px 3px; border-bottom: 1px solid #e8edf1; overflow-wrap: anywhere; }
  .receipt-preview .receipt-lines th:nth-child(1) { width: 36%; }
  .receipt-preview .receipt-lines th:nth-child(2) { width: 27%; }
  .receipt-preview .receipt-lines th:nth-child(3) { width: 8%; }
  .receipt-preview .receipt-lines th:nth-child(4) { width: 29%; }
  .receipt-preview tfoot td { font-weight: 500; }
  .receipt-preview .total td { font-weight: 700; font-size: 12px; border-top: 2px solid #1c5d79; color: #102a43; }
  .receipt-preview .paid td { color: #075e45; font-weight: 700; letter-spacing: .05em; text-align: center; background: #edf8f3; }
  .receipt-preview .payment-history { margin-top: 12px; }
  .receipt-preview .payment-history h3 { margin-bottom: 5px; font-size: 11px; color: #102a43; }
  .receipt-preview .payment-history table { font-size: 9px; }
  .receipt-preview .payment-history th { font-size: 8px; }
  .receipt-preview .foot { margin-top: 10px; text-align: center; }
  .receipt-preview tfoot td:first-child { color: #52525b; }
`;

/**
 * Print receipt HTML without navigating: writes it into a hidden iframe and
 * prints that frame only, so the app UI never appears on paper.
 */
export function printReceiptsHtml(html: string, title = "Receipts"): void {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${receiptPrintCss(html)}</style></head><body>${html}</body></html>`,
  );
  doc.close();
  const doPrint = () => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(() => iframe.remove(), 1000);
    }
  };
  // Give the frame a tick to lay out images/fonts before printing. Also wait
  // (capped) for running CSS animations — typically a Radix dialog's EXIT
  // animation — to finish first: window.print() blocks the renderer, and
  // freezing mid-animation swallows the animationend event the dialog needs
  // to unmount, leaving it stuck open behind the print sheet.
  setTimeout(() => {
    let printed = false;
    const print = () => {
      if (printed) return;
      printed = true;
      doPrint();
    };
    // Infinite animations (spinners) never settle — cap the wait.
    const cap = setTimeout(print, 400);
    // Wait a frame first so an exit animation that started with the latest
    // render is registered before we snapshot the running set.
    requestAnimationFrame(() => {
      const running =
        typeof document.getAnimations === "function"
          ? document.getAnimations()
          : [];
      Promise.allSettled(running.map((a) => a.finished)).then(() => {
        clearTimeout(cap);
        print();
      });
    });
  }, 150);
}
