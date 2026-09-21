import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Link, useParams, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { fmtMoney, periodLabel } from "@/lib/format";
import { ArrowLeft, Printer } from "lucide-react";
import { useEffect } from "react";
import { useLanguage } from "@/lib/i18n";

type BillForPrint = {
  _id: string;
  year: number;
  month: number;
  number?: number;
  currency: string;
  lines: { key: string; label: string; unitPrice: number; quantity: number; amount: number }[];
  total: number;
  kwh?: number;
  status: string;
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
};

/** Escape user text for safe HTML interpolation in the receipt template. */
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

function money(cents: number, currency: string): string {
  return fmtMoney(cents, currency);
}

function receiptHtml(b: BillForPrint, tenant: string, station: string): string {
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

  return `
  <div class="receipt">
    <header>
      <h1>${esc(tenant)}</h1>
      <p class="muted">Utility receipt · Station status: ${esc(station)}</p>
      <h2>Payment Receipt — ${esc(periodLabel(b.year, b.month))}</h2>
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
        <p class="muted">${new Date().toLocaleDateString()}</p>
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
        ${
          b.dueAmount > 0
            ? `<tr><td colspan="3">Remaining due</td><td class="r">${money(b.dueAmount, b.currency)}</td></tr>`
            : `<tr class="paid"><td colspan="4">✓ PAID IN FULL</td></tr>`
        }
      </tfoot>
    </table>
    <p class="foot muted">Thank you for your payment. Keep this receipt for your records.</p>
  </div>`;
}

const PRINT_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; background: #f5f5f5; padding: 24px 12px; }
  .receipt { background: #fff; max-width: 640px; margin: 0 auto 28px; padding: 28px 32px; border: 1px solid #e4e4e7; box-shadow: 0 1px 4px rgba(0,0,0,.08); page-break-inside: avoid; }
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
  .foot { margin-top: 16px; text-align: center; }
  @media print {
    body { background: #fff; padding: 0; }
    .receipt { border: none; box-shadow: none; margin: 0 auto; }
    .toolbar { display: none !important; }
  }
`;

export default function BillReceipts() {
  const { t } = useLanguage();
  const { id } = useParams(); // single-bill mode (optional)
  const [params] = useSearchParams();
  const idsParam = params.get("ids"); // comma-separated batch mode

  const ids: string[] = id
    ? [id]
    : (idsParam ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);

  const bills = useQuery(api.bills.listForPrint, {
    ids: ids as any,
  }) as BillForPrint[] | undefined;

  useEffect(() => {
    // Auto-open the print dialog once data is on screen.
    if (bills && bills.length > 0) {
      const t = setTimeout(() => window.print(), 400);
      return () => clearTimeout(t);
    }
  }, [bills]);

  return (
    <div className="min-h-screen bg-muted/40">
      <style>{PRINT_CSS}</style>
      <div className="toolbar mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to={history.length > 1 ? -1 as any : "/app/clients"}>
            <ArrowLeft className="mr-1.5 size-4" /> {t("Back")}
          </Link>
        </Button>
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" /> {t("Print")}
        </Button>
      </div>

      <div id="receipts">
        {!bills ? (
          <p className="py-24 text-center text-sm text-muted-foreground">{t("Preparing receipts…")}</p>
        ) : bills.length === 0 ? (
          <p className="py-24 text-center text-sm text-muted-foreground">
            {t("No receipts to show — the bills may have been voided or are unavailable.")}
          </p>
        ) : (
          bills.map((b) => (
            <div
              key={b._id}
              dangerouslySetInnerHTML={{
                __html: receiptHtml(
                  b,
                  b.tenantName,
                  b.stationStatus ?? "operational",
                ),
              }}
            />
          ))
        )}
      </div>
    </div>
  );
}
