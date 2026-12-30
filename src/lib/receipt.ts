import { fmtBillMoney, fmtMoney, periodLabel } from "@/lib/format";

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

export function receiptHtml(b: ReceiptBill, tenant: string, station: string): string {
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
  const rows = b.lines
    .map(
      (l) => `
      <tr>
        <td>${esc(l.label)}</td>
        <td class="r">${billMoney(l.unitPrice, l.unitPriceUsd)}</td>
        <td class="r">${l.quantity}</td>
        <td class="r">${billMoney(l.amount, l.amountUsd)}</td>
      </tr>`,
    )
    .join("");
  const paymentRows = (b.paymentHistory ?? [])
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
        ${b.paymentHistoryTruncated ? `<p class="muted">Showing the latest ${b.paymentHistory?.length ?? 0} of ${b.approvedPaymentCount ?? b.paymentHistory?.length ?? 0} approved payments.</p>` : ""}
      </section>`
    : "";

  return `
  <article class="receipt">
    <header class="receipt-header">
      <h1>${esc(tenant)}</h1>
      <div class="receipt-heading">
        <div>
          <p class="muted">Bill statement · Station status: ${esc(station)}</p>
          <h2>Bill statement — ${esc(periodLabel(b.year, b.month))}</h2>
        </div>
        <div class="receipt-number"><span class="muted">Bill</span><strong class="mono">${
          b.number !== undefined ? esc(`#${b.number}`) : esc(b._id.slice(-8).toUpperCase())
        }</strong></div>
      </div>
      ${b.usdToLbpRate ? `<p class="muted receipt-rate">Rate used: 1 USD = ${b.usdToLbpRate.toLocaleString("en-US")} LBP</p>` : ""}
    </header>
    <section class="meta">
      <div class="bill-to">
        <p class="eyebrow">Bill to</p>
        <p><strong>${esc(b.client?.name ?? "")} ${esc(b.client?.family ?? "")}</strong></p>
        <p class="muted">Client code: ${esc(b.client?.code ?? "—")}</p>
        <p class="muted">${esc(
          [b.client?.address, b.client?.building && `Bldg ${b.client.building}`, b.client?.street]
            .filter(Boolean)
            .join(" · "),
        )}</p>
      </div>
      <div class="r bill-dates">
        <p class="muted">Issued ${new Date().toLocaleDateString()}</p>
        ${
          b.status !== "void" && b.dueAmount > 0 && b.dueDate
            ? `<p class="muted">Due date: ${new Date(b.dueDate).toLocaleDateString()}</p>`
            : ""
        }
      </div>
    </section>
    <table class="receipt-lines">
      <thead>
        <tr><th>Description</th><th class="r">Unit</th><th class="r">Qty</th><th class="r">Amount</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="total"><td colspan="3">Total</td><td class="r">${billMoney(b.total, b.totalUsd)}</td></tr>
        <tr><td colspan="3">Paid</td><td class="r">${billMoney(b.paidAmount)}</td></tr>
        ${b.lines.some((l) => l.key === "vat") ? `<tr class="vat-note"><td colspan="4">VAT / TVA included in total where shown as a line above</td></tr>` : ""}
        ${b.status === "void"
          ? `<tr><td colspan="4">CANCELLED — no payment due on this bill</td></tr>`
          : b.dueAmount > 0
            ? `<tr><td colspan="3">Remaining due</td><td class="r">${billMoney(b.dueAmount)}</td></tr>`
            : b.paidAmount >= b.total && b.total > 0
              ? `<tr class="paid"><td colspan="4">✓ PAID IN FULL</td></tr>`
              : `<tr><td colspan="4">No balance due</td></tr>`}
      </tfoot>
    </table>
    ${paymentHistory}
    <p class="foot muted">Statement of this bill and its approved payments. This is not a receipt for an individual collection.</p>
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
    .receipt + .receipt { break-before: page; page-break-before: always; }
  }
`;

/**
 * Popup-preview variant of the print CSS, scoped under `.receipt-preview`
 * so it can't leak into the host app (no body rules).
 */
export const PREVIEW_CSS = `
  .receipt-preview { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #17212b; }
  .receipt-preview .receipt { background: #fff; width: 100%; max-width: 198mm; margin: 0 auto 16px; padding: 9mm; border: 1px solid #d9e0e6; box-shadow: 0 2px 10px rgba(25,42,58,.08); font-size: 12px; }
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
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${html}</body></html>`,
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
