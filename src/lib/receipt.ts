import { fmtMoney, periodLabel } from "@/lib/format";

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
  lines: { key: string; label: string; unitPrice: number; quantity: number; amount: number }[];
  total: number;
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
  const rows = b.lines
    .map(
      (l) => `
      <tr>
        <td>${esc(l.label)}</td>
        <td class="r">${money(l.unitPrice, b.currency)}</td>
        <td class="r">${l.quantity}</td>
        <td class="r">${money(l.amount, b.currency)}</td>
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
  <div class="receipt">
    <header>
      <h1>${esc(tenant)}</h1>
      <p class="muted">Bill statement · Station status: ${esc(station)}</p>
      <h2>Bill statement — ${esc(periodLabel(b.year, b.month))}</h2>
    </header>
    <section class="meta">
      <div>
        <p><strong>${esc(b.client?.name ?? "")} ${esc(b.client?.family ?? "")}</strong></p>
        <p class="muted">Client code: ${esc(b.client?.code ?? "—")}</p>
        <p class="muted">${esc(
          [b.client?.address, b.client?.building && `Bldg ${b.client.building}`, b.client?.street]
            .filter(Boolean)
            .join(" · "),
        )}</p>
      </div>
      <div class="r">
        <p class="muted">Bill</p>
        <p class="mono">${
          b.number !== undefined ? esc(`#${b.number}`) : esc(b._id.slice(-8).toUpperCase())
        }</p>
        <p class="muted">${new Date().toLocaleDateString()}</p>
        ${
          b.status !== "void" && b.dueAmount > 0 && b.dueDate
            ? `<p class="muted">Due date: ${new Date(b.dueDate).toLocaleDateString()}</p>`
            : ""
        }
      </div>
    </section>
    <table>
      <thead>
        <tr><th>Description</th><th class="r">Unit</th><th class="r">Qty</th><th class="r">Amount</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr class="total"><td colspan="3">Total</td><td class="r">${money(b.total, b.currency)}</td></tr>
        <tr><td colspan="3">Paid</td><td class="r">${money(b.paidAmount, b.currency)}</td></tr>
        ${b.lines.some((l) => l.key === "vat") ? `<tr class="vat-note"><td colspan="4">VAT / TVA included in total where shown as a line above</td></tr>` : ""}
        ${b.status === "void"
          ? `<tr><td colspan="4">CANCELLED — no payment due on this bill</td></tr>`
          : b.dueAmount > 0
            ? `<tr><td colspan="3">Remaining due</td><td class="r">${money(b.dueAmount, b.currency)}</td></tr>`
            : b.paidAmount >= b.total && b.total > 0
              ? `<tr class="paid"><td colspan="4">✓ PAID IN FULL</td></tr>`
              : `<tr><td colspan="4">No balance due</td></tr>`}
      </tfoot>
    </table>
    ${paymentHistory}
    <p class="foot muted">Statement of this bill and its approved payments. This is not a receipt for an individual collection.</p>
  </div>`;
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
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; background: #f5f5f5; padding: 16px 8px; }
  .receipt { background: #fff; max-width: 640px; margin: 0 auto 24px; padding: 28px 32px; border: 1px solid #e4e4e7; box-shadow: 0 1px 4px rgba(0,0,0,.08); }
  h1 { font-size: 20px; letter-spacing: -.02em; }
  h2 { font-size: 15px; margin-top: 10px; font-weight: 600; }
  .muted { color: #71717a; font-size: 12px; }
  .r { text-align: right; }
  .mono { font-family: ui-monospace, monospace; font-size: 13px; }
  header { border-bottom: 2px solid #111; padding-bottom: 12px; margin-bottom: 16px; }
  .payment-history { margin-top: 18px; }
  .payment-history h3 { margin-bottom: 6px; font-size: 12px; }
  .meta { display: flex; justify-content: space-between; gap: 16px; font-size: 13px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; border-bottom: 1px solid #d4d4d8; padding: 6px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #52525b; }
  td { padding: 7px 4px; border-bottom: 1px solid #f4f4f5; }
  tfoot td { font-weight: 500; }
  .total td { font-weight: 700; font-size: 14px; border-top: 2px solid #111; }
  .paid td { color: #047857; font-weight: 700; letter-spacing: .05em; text-align: center; background: #ecfdf5; }
  .vat-note td { color: #52525b; font-size: 11px; font-style: italic; border-bottom: none; }
  .foot { margin-top: 16px; text-align: center; }
  @media print {
    body { background: #fff; padding: 0; }
    .receipt { border: none; box-shadow: none; margin: 0 auto; }
  }
`;

/**
 * Popup-preview variant of the print CSS, scoped under `.receipt-preview`
 * so it can't leak into the host app (no body rules).
 */
export const PREVIEW_CSS = `
  .receipt-preview { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; }
  .receipt-preview .receipt { background: #fff; max-width: 560px; margin: 0 auto 16px; padding: 20px 24px; border: 1px solid #e4e4e7; box-shadow: 0 1px 4px rgba(0,0,0,.06); font-size: 13px; }
  .receipt-preview h1 { font-size: 18px; letter-spacing: -.02em; }
  .receipt-preview h2 { font-size: 14px; margin-top: 8px; font-weight: 600; }
  .receipt-preview .muted { color: #71717a; font-size: 11px; }
  .receipt-preview .r { text-align: right; }
  .receipt-preview .mono { font-family: ui-monospace, monospace; font-size: 12px; }
  .receipt-preview header { border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
  .receipt-preview .meta { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
  .receipt-preview table { width: 100%; border-collapse: collapse; }
  .receipt-preview th { text-align: left; border-bottom: 1px solid #d4d4d8; padding: 5px 4px; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: #52525b; }
  .receipt-preview td { padding: 6px 4px; border-bottom: 1px solid #f4f4f5; }
  .receipt-preview tfoot td { font-weight: 500; }
  .receipt-preview .total td { font-weight: 700; font-size: 13px; border-top: 2px solid #111; }
  .receipt-preview .paid td { color: #047857; font-weight: 700; letter-spacing: .05em; text-align: center; background: #ecfdf5; }
  .receipt-preview .foot { margin-top: 12px; text-align: center; }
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
