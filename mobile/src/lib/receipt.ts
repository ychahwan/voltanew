/**
 * Mobile port of the web app's receipt renderer (web: src/lib/receipt.ts).
 *
 * The HTML structure, labels and print CSS are identical to the web app's
 * `receiptHtml` — the same paper output comes out of the Android print
 * framework (Save as PDF or a physical printer) so office and field
 * receipts look exactly the same.
 *
 * All interpolated values go through esc() — the HTML is handed to the
 * native print WebView.
 */
import * as Print from "expo-print";

/** Bill row as returned by the `bills.listForPrint` query (server-computed). */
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

/**
 * Money exactly as the web prints it: "1,234.50 USD" (2 decimals) /
 * "12,500,000 LBP" (0 decimals).
 */
function money(cents: number, currency: string): string {
  const value = cents / 100;
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  })} ${currency}`;
}

function billMoney(b: ReceiptBill, cents: number, usdCents?: number): string {
  if (b.currency !== "LBP" || !b.usdToLbpRate || !Number.isFinite(b.usdToLbpRate)) {
    return money(cents, b.currency);
  }
  const lbp = money(cents, "LBP");
  const usd = money(usdCents ?? Math.round(cents / b.usdToLbpRate), "USD");
  return b.displayCurrency === "USD" ? `${usd} · ${lbp}` : `${lbp} · ${usd}`;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Full period label, same as web: "September 2026". */
export function periodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[Math.min(Math.max(month, 1), 12) - 1]} ${year}`;
}

/** Deterministic en-US date (device locale would vary on the street). */
function formatDate(ts?: number): string {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * The bill receipt — same layout as the web app's "Print bill" output:
 * header (tenant + station status + period), client/bill meta, the lines
 * table (Description / Unit / Qty / Amount) with Total, Paid, VAT note and
 * either Remaining due or a PAID IN FULL banner.
 */
export function receiptHtml(b: ReceiptBill): string {
  const tenant = b.tenantName || "Utility";
  const station = b.stationStatus ?? "operational";
  const rows = b.lines
    .map(
      (l) => `
      <tr>
        <td>${esc(l.label)}</td>
        <td class="r">${billMoney(b, l.unitPrice, l.unitPriceUsd)}</td>
        <td class="r">${l.quantity}</td>
        <td class="r">${billMoney(b, l.amount, l.amountUsd)}</td>
      </tr>`,
    )
    .join("");

  return `
  <div class="receipt">
    <header>
      <h1>${esc(tenant)}</h1>
      <p class="muted">Utility receipt · Station status: ${esc(station)}</p>
      <h2>Payment Receipt — ${esc(periodLabel(b.year, b.month))}</h2>
      ${b.usdToLbpRate ? `<p class="muted">Rate used: 1 USD = ${b.usdToLbpRate.toLocaleString("en-US")} LBP</p>` : ""}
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
        <p class="muted">Receipt for bill</p>
        <p class="mono">${
          b.number !== undefined ? esc(`#${b.number}`) : esc(b._id.slice(-8).toUpperCase())
        }</p>
        <p class="muted">${formatDate(Date.now())}</p>
        ${
          b.dueAmount > 0 && b.dueDate
            ? `<p class="muted">Due date: ${formatDate(b.dueDate)}</p>`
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
        <tr class="total"><td colspan="3">Total</td><td class="r">${billMoney(b, b.total, b.totalUsd)}</td></tr>
        <tr><td colspan="3">Paid</td><td class="r">${billMoney(b, b.paidAmount)}</td></tr>
        ${b.lines.some((l) => l.key === "vat") ? `<tr class="vat-note"><td colspan="4">VAT / TVA included in total where shown as a line above</td></tr>` : ""}
        ${
          b.dueAmount > 0
            ? `<tr><td colspan="3">Remaining due</td><td class="r">${billMoney(b, b.dueAmount)}</td></tr>`
            : `<tr class="paid"><td colspan="4">✓ PAID IN FULL</td></tr>`
        }
      </tfoot>
    </table>
    <p class="foot muted">Thank you for your payment. Keep this receipt for your records.</p>
  </div>`;
}

/**
 * Payment receipt for a PARTIAL collection — prints just what was received on
 * the visit plus the bill's remaining balance. Same layout as the web app's
 * collect dialog ("Print part-payment receipt").
 */
export function paymentReceiptHtml(o: {
  /** Row from `bills.listForPrint` (server-computed paid/total/client/tenant). */
  bill: ReceiptBill;
  /** Cents recorded in THIS visit (still pending admin approval). */
  amountReceived: number;
  method: string;
}): string {
  const b = o.bill;
  const tenant = b.tenantName || "Utility";
  const station = b.stationStatus ?? "operational";
  const paidBefore = b.paidAmount;
  const remainingDue = Math.max(0, b.total - paidBefore - o.amountReceived);
  const clientAddress =
    [b.client?.address, b.client?.building && `Bldg ${b.client.building}`, b.client?.street]
      .filter(Boolean)
      .join(" · ") || "—";

  return `
  <div class="receipt">
    <header>
      <h1>${esc(tenant)}</h1>
      <p class="muted">Payment receipt · Station status: ${esc(station)}</p>
      <h2>Cash / Transfer Receipt — ${esc(periodLabel(b.year, b.month))}</h2>
    </header>
    <section class="meta">
      <div>
        <p><strong>${esc(b.client?.name ?? "")} ${esc(b.client?.family ?? "")}</strong></p>
        <p class="muted">Client code: ${esc(b.client?.code ?? "—")}</p>
        <p class="muted">${esc(clientAddress)}</p>
      </div>
      <div class="r">
        <p class="muted">Against bill</p>
        <p class="mono">${esc(b._id.slice(-8).toUpperCase())}</p>
        <p class="muted">${new Date().toLocaleString("en-US")}</p>
      </div>
    </section>
    <table>
      <tfoot>
        <tr><td colspan="2">Bill total</td><td class="r">${money(b.total, b.currency)}</td></tr>
        <tr><td colspan="2">Paid on previous visits</td><td class="r">${money(paidBefore, b.currency)}</td></tr>
        <tr class="total"><td colspan="2">Amount received now</td><td class="r">${money(o.amountReceived, b.currency)}</td></tr>
        <tr><td colspan="2">Method</td><td class="r">${esc(o.method)}</td></tr>
        <tr><td colspan="2">Balance remaining</td><td class="r">${money(remainingDue, b.currency)}</td></tr>
      </tfoot>
    </table>
    <p class="foot muted">Partial payment acknowledged. The remaining balance stays due on the account.</p>
  </div>`;
}

/** Print CSS copied verbatim from the web app so paper output matches. */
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
  .meta { display: flex; justify-content: space-between; gap: 16px; font-size: 13px; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; border-bottom: 1px solid #d4d4d8; padding: 6px 4px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #52525b; }
  td { padding: 7px 4px; border-bottom: 1px solid #f4f4f5; }
  tfoot td { font-weight: 500; }
  .total td { font-weight: 700; font-size: 14px; border-top: 2px solid #111; }
  .paid td { color: #047857; font-weight: 700; letter-spacing: .05em; text-align: center; background: #ecfdf5; }
  .vat-note td { color: #52525b; font-size: 11px; font-style: italic; border-bottom: none; }
  .foot { margin-top: 16px; text-align: center; }
`;

/** Wrap rendered receipt HTML in a full document for the print WebView. */
function wrapDocument(html: string, title: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${html}</body></html>`;
}

/**
 * Print one or more receipts through the Android print framework: opens the
 * system print dialog (physical printer or Save as PDF). Equivalent to the
 * web app's hidden-iframe window.print() flow.
 */
export async function printReceiptsHtml(html: string, title = "Receipts"): Promise<void> {
  await Print.printAsync({ html: wrapDocument(html, title) });
}
