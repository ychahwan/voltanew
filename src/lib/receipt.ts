import { fmtMoney, periodLabel } from "./format";
import { convertMoney } from "./billing";
import { normalizeReceiptPaperSize } from "./receipt-layout";
import { arabicNumberWords } from "./arabic-number-words";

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
  lines: { key: string; label: string; unitPrice: number; quantity: number; amount: number; sourceCurrency?: string; unitPriceUsd?: number; amountUsd?: number }[];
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
    balanceDue?: number;
  } | null;
  tenantName: string;
  businessPhoneNumbers?: string[];
  stationStatus: string | null;
  zone?: string;
  meters?: {
    number: string;
    box?: string;
    amperage?: string;
    previousValue?: number;
    currentValue?: number;
  }[];
  createdAt?: number;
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

const CODE39_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
const CODE39_PATTERNS = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064,
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c,
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016,
  0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8,
  0x0a2, 0x08a, 0x02a,
];
const CODE39_START_STOP = 0x094;

/** Produce a real Code 39 SVG for the app's uppercase CL-000001 subscriber codes. */
export function subscriberBarcodeSvg(value: string): string {
  const code = value.trim().toUpperCase();
  if (!code || code.length > 80 || [...code].some((char) => !CODE39_ALPHABET.includes(char))) {
    return `<span class="barcode-fallback" dir="ltr">${esc(value || "—")}</span>`;
  }
  const symbols = `*${code}*`;
  const rects: string[] = [];
  let x = 10;
  for (let symbolIndex = 0; symbolIndex < symbols.length; symbolIndex += 1) {
    const char = symbols[symbolIndex]!;
    const pattern = char === "*" ? CODE39_START_STOP : CODE39_PATTERNS[CODE39_ALPHABET.indexOf(char)]!;
    for (let bit = 0; bit < 9; bit += 1) {
      const width = pattern & (1 << (8 - bit)) ? 2 : 1;
      if (bit % 2 === 0) rects.push(`<rect x="${x}" y="0" width="${width}" height="32"/>`);
      x += width;
    }
    if (symbolIndex < symbols.length - 1) x += 1;
  }
  const width = x + 10;
  return `<svg class="subscriber-barcode" role="img" aria-label="${esc(`Barcode ${code}`)}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 32" preserveAspectRatio="none"><rect width="${width}" height="32" fill="#fff"/>${rects.join("")}</svg>`;
}

function toLbp(cents: number, currency: string, rate?: number): number | undefined {
  if (currency === "LBP") return cents;
  if (currency === "USD" && rate) return convertMoney(cents, "USD", "LBP", rate);
  return undefined;
}

function toUsd(cents: number, currency: string, rate?: number): number | undefined {
  if (currency === "USD") return cents;
  if (currency === "LBP" && rate) return convertMoney(cents, "LBP", "USD", rate);
  return undefined;
}

function fmtLbp(cents: number | undefined): string {
  return cents === undefined ? "—" : `${fmtMoney(cents, "LBP").replace(/ LBP$/, "")} ل.ل`;
}

function fmtUsd(cents: number | undefined): string {
  return cents === undefined ? "—" : `$${fmtMoney(cents, "USD").replace(/ USD$/, "")}`;
}

function statementDate(timestamp?: number): string {
  if (timestamp === undefined) return "—";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Beirut",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(timestamp);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("day")}/${part("month")}/${part("year")}`;
}

function serviceAmount(lines: ReceiptBill["lines"], bill: ReceiptBill): number | undefined {
  let total = 0;
  for (const line of lines) {
    const currency = line.sourceCurrency ?? bill.currency;
    const amount = toLbp(line.amount, currency, bill.usdToLbpRate);
    if (amount === undefined) return undefined;
    total += amount;
  }
  return total;
}

export function receiptHtml(
  b: ReceiptBill,
  tenant = b.tenantName,
  station = b.stationStatus ?? "operational",
): string {
  const paperSize = normalizeReceiptPaperSize(b.receiptPaperWidthMm, b.receiptPaperHeightMm);
  const accountCode = b.client?.code ?? "—";
  const clientName = [b.client?.name, b.client?.family].filter(Boolean).join(" ") || "—";
  const arabicMonths = [
    "كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران",
    "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول",
  ];
  const period = `${arabicMonths[b.month - 1] ?? periodLabel(b.year, b.month)} ${b.year}`;
  const electricityLines = b.lines.filter((line) => line.key.startsWith("sw:") || line.key.startsWith("elec:"));
  const usageLines = electricityLines.filter((line) => line.key.endsWith(":kwh") || line.key === "elec:consumption");
  const subscriptionLines = electricityLines.filter((line) => !usageLines.includes(line));
  const internetLines = b.lines.filter((line) => line.key.startsWith("internet:"));
  const dishLines = b.lines.filter((line) => line.key.startsWith("tv:"));
  const hasElectricity = electricityLines.length > 0;
  const hasInternet = internetLines.length > 0;
  const hasDish = dishLines.length > 0;
  const services = [
    hasElectricity ? "مولد كهربائي" : "",
    hasInternet ? "إنترنت" : "",
    hasDish ? "دش" : "",
  ].filter(Boolean).join("، ") || "—";
  const meters = b.meters ?? [];
  const meterValues = (get: (meter: NonNullable<ReceiptBill["meters"]>[number]) => string | number | undefined) =>
    meters.map(get).filter((value) => value !== undefined && value !== "").join("، ") || "—";
  const balanceLbp = b.client?.balanceDue ?? 0;
  const totalLbp = toLbp(b.total, b.currency, b.usdToLbpRate);
  const totalUsd = b.totalUsd ?? toUsd(b.total, b.currency, b.usdToLbpRate);
  const balanceUsd = toUsd(balanceLbp, "LBP", b.usdToLbpRate);
  const balanceDisplay = `${fmtLbp(balanceLbp)} · ${fmtUsd(balanceUsd)}`;
  const chargeRow = (label: string, lines: ReceiptBill["lines"]) =>
    lines.length
      ? `<div class="statement-row"><span>${label}</span><strong dir="ltr">${fmtLbp(serviceAmount(lines, b))}</strong></div>`
      : "";
  const usageFormula = usageLines.map((line) => {
    const currency = line.sourceCurrency ?? b.currency;
    return `${line.quantity.toLocaleString("en-US")} × ${fmtLbp(toLbp(line.unitPrice, currency, b.usdToLbpRate))}`;
  }).join(" + ");
  const usageRow = usageLines.length
    ? `<div class="statement-row"><span>كيلو واط <bdi dir="ltr">(${usageFormula})</bdi></span><strong dir="ltr">${fmtLbp(serviceAmount(usageLines, b))}</strong></div>`
    : "";
  const phoneLine = (b.businessPhoneNumbers ?? []).filter(Boolean).map((phone) => `<bdi dir="ltr">${esc(phone)}</bdi>`).join(" · ");
  const dataCell = (value: string | number) => `<bdi dir="ltr">${esc(String(value))}</bdi>`;
  const officeRow = (label: string, value: string | number) => `<div class="office-row"><span>${label}</span><strong>${dataCell(value)}</strong></div>`;
  const amountWords = totalLbp === undefined ? "—" : arabicNumberWords(Math.round(totalLbp / 100));
  const billCodeBarcode = subscriberBarcodeSvg(accountCode);
  const buildingAddress = [b.client?.building, b.client?.address].filter(Boolean).join(" · ") || "—";
  const issueRate = b.usdToLbpRate?.toLocaleString("en-US") ?? "—";
  const usageQuantity = b.kwh ?? usageLines.reduce((sum, line) => sum + line.quantity, 0);
  const mainReadingBoxes = hasElectricity
    ? `<div class="reading-boxes">
        <div class="reading-box"><span>عداد سابق</span><strong>${dataCell(meterValues((meter) => meter.previousValue))}</strong></div>
        <div class="reading-box"><span>عداد حالي</span><strong>${dataCell(meterValues((meter) => meter.currentValue))}</strong></div>
        <div class="reading-box reading-used"><span>مصروف</span><strong>${dataCell(usageQuantity.toLocaleString("en-US"))}</strong></div>
      </div>`
    : "";
  const electricityDetails = hasElectricity
    ? `<div class="electricity-details">
        <div class="detail-row"><span>عداد رقم</span><strong>${dataCell(meterValues((meter) => meter.number))}</strong></div>
        <div class="detail-row"><span>العلبة</span><strong>${dataCell(meterValues((meter) => meter.box))}</strong></div>
        <div class="detail-row"><span>أمبير</span><strong>${dataCell(meterValues((meter) => meter.amperage))}</strong></div>
      </div>`
    : "";
  const serviceRows = `${chargeRow("الإشتراك", subscriptionLines)}${usageRow}${chargeRow("إنترنت", internetLines)}${chargeRow("دش", dishLines)}<div class="statement-row statement-subtotal"><span>المجموع</span><strong dir="ltr">${fmtLbp(totalLbp)}</strong></div>`;
  const officeRows = [
    officeRow("المشترك", clientName),
    officeRow("المنطقة", b.zone || "—"),
    ...(hasElectricity ? [
      officeRow("عداد رقم", meterValues((meter) => meter.number)),
      officeRow("عداد سابق", meterValues((meter) => meter.previousValue)),
      officeRow("عداد حالي", meterValues((meter) => meter.currentValue)),
      officeRow("مصروف", usageQuantity.toLocaleString("en-US")),
      ...(subscriptionLines.length ? [officeRow("الإشتراك", fmtLbp(serviceAmount(subscriptionLines, b)))] : []),
      ...(usageLines.length ? [officeRow("كيلو واط", fmtLbp(serviceAmount(usageLines, b)))] : []),
    ] : []),
    ...(hasInternet ? [officeRow("إنترنت", fmtLbp(serviceAmount(internetLines, b)))] : []),
    ...(hasDish ? [officeRow("دش", fmtLbp(serviceAmount(dishLines, b)))] : []),
    officeRow("المجموع", fmtLbp(totalLbp)),
    officeRow("مجموع الإيصال", fmtLbp(totalLbp)),
    officeRow("القيمة بالدولار", fmtUsd(totalUsd)),
    officeRow("رصيد حالي", balanceDisplay),
  ].join("");

  return `<article class="receipt utility-bill" lang="ar" dir="rtl" data-station="${esc(station)}" data-paper-width-mm="${paperSize.widthMm}" data-paper-height-mm="${paperSize.heightMm}" style="--receipt-content-width:${paperSize.widthMm - 8}mm;--receipt-content-height:${paperSize.heightMm - 8}mm;--receipt-ratio-width:${paperSize.widthMm - 8};--receipt-ratio-height:${paperSize.heightMm - 8}">
    <section class="statement-main">
      <header class="statement-header">
        <div class="statement-company"><h1>${esc(tenant)}</h1>${phoneLine ? `<div class="statement-phones">${phoneLine}</div>` : ""}</div>
        <div class="statement-heading"><strong>إيصال اشتراك: ${esc(services)}</strong><span>${esc(period)} (نسخة)</span></div>
        <div class="statement-code">${billCodeBarcode}<strong>${dataCell(accountCode)}</strong></div>
      </header>
      <div class="statement-details${hasElectricity ? " has-electricity" : ""}">
        <div class="subscriber-details">
          <div class="detail-row"><span>المشترك</span><strong>${dataCell(clientName)}</strong></div>
          <div class="detail-row"><span>المنطقة</span><strong>${dataCell(b.zone || "—")}</strong></div>
          <div class="detail-row"><span>العنوان</span><strong>${dataCell(buildingAddress)}</strong></div>
          <div class="detail-row"><span>الشارع</span><strong>${dataCell(b.client?.street || "—")}</strong></div>
        </div>
        ${electricityDetails}
      </div>
      ${mainReadingBoxes}
      <div class="charge-rows">${serviceRows}</div>
      <div class="receipt-total">
        <div><span>مجموع الإيصال</span><strong class="total-lbp" dir="ltr">${fmtLbp(totalLbp)}</strong></div>
        <div><span>القيمة بالدولار</span><strong dir="ltr">${fmtUsd(totalUsd)}</strong></div>
        <div><span>رصيد حالي</span><strong dir="ltr">${balanceDisplay}</strong></div>
      </div>
      <p class="amount-words">مبلغ وقدره: فقط ${esc(amountWords)} ليرة لبنانية لا غير.</p>
      <footer class="statement-footer">
        <div>سعر الدولار في تاريخ الإصدار بحسب الوزارة: <bdi dir="ltr">${esc(issueRate)}</bdi><br>تاريخ الإصدار: <bdi dir="ltr">${statementDate(b.createdAt)}</bdi></div>
        <div class="signature-box" aria-label="مكان التوقيع"></div>
      </footer>
    </section>
    <aside class="statement-office">
      <strong class="office-title">نسخة المكتب</strong>
      <div class="office-code">${billCodeBarcode}<strong>${dataCell(accountCode)}</strong><span>${esc(period)}</span></div>
      <div class="office-rows">${officeRows}</div>
    </aside>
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
  body { font-family: Arial, "IBM Plex Sans Arabic", sans-serif; color: #000; background: #eef2f5; padding: 12px 8px; }
  .receipt { background: #fff; width: 100%; max-width: 210mm; margin: 0 auto 16px; padding: 4mm; border: 1px solid #d9e0e6; }
  .utility-bill { direction: rtl; display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 1fr); width: 202mm; height: 90mm; overflow: hidden; color: #000; font-family: Arial, "IBM Plex Sans Arabic", sans-serif; font-size: 8pt; line-height: 1.12; }
  .statement-main { min-width: 0; min-height: 0; padding: 2mm 2.5mm; display: flex; flex-direction: column; gap: 0; }
  .statement-office { min-width: 0; min-height: 0; padding: 2mm 2mm 1.5mm; border-right: 2px dashed #000; display: flex; flex-direction: column; gap: 1mm; }
  .statement-header { display: grid; grid-template-columns: 1fr 1.2fr 1fr; align-items: center; gap: 1mm; padding-bottom: .6mm; border-bottom: 2px solid #000; }
  .statement-company { min-width: 0; overflow-wrap: anywhere; }
  .statement-company h1 { font-size: 13pt; line-height: 1.05; }
  .statement-phones { direction: ltr; unicode-bidi: isolate; font-size: 8pt; line-height: 1.15; }
  .statement-heading { min-width: 0; text-align: center; display: grid; gap: .7mm; }
  .statement-heading strong { font-size: 9.5pt; line-height: 1.15; }
  .statement-heading span { font-size: 8pt; }
  .statement-code { min-width: 0; display: grid; justify-items: center; gap: .4mm; direction: ltr; }
  .subscriber-barcode { display: block; width: 42mm; height: 5mm; shape-rendering: crispEdges; }
  .statement-code strong { font-size: 9pt; }
  .statement-details { min-width: 0; display: grid; grid-template-columns: 1.5fr 1fr; gap: 2mm; }
  .statement-details:not(.has-electricity) { grid-template-columns: 1fr; }
  .subscriber-details, .electricity-details { min-width: 0; }
  .detail-row, .office-row { min-width: 0; display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; padding: 0; border-bottom: 1px solid #ccc; }
  .detail-row strong, .office-row strong { min-width: 0; max-width: 72%; overflow-wrap: anywhere; text-align: left; }
  .reading-boxes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8mm; }
  .reading-box { min-width: 0; padding: .4mm; border: 1px solid #000; display: grid; justify-items: center; gap: .2mm; }
  .reading-box span { font-size: 8pt; }
  .reading-box strong { font-size: 11pt; line-height: 1; }
  .reading-used { border-width: 2px; }
  .reading-used strong { font-size: 12pt; }
  .charge-rows { min-width: 0; display: grid; align-content: start; }
  .statement-row { min-width: 0; display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; padding: 0; line-height: 1.05; border-bottom: 1px solid #ccc; }
  .statement-row span { min-width: 0; overflow-wrap: anywhere; }
  .statement-row strong { white-space: nowrap; }
  .statement-subtotal { font-weight: 700; border-bottom: 1px solid #000; }
  .statement-details bdi, .statement-row bdi, .receipt-total bdi, .statement-footer bdi { direction: ltr; unicode-bidi: isolate; }
  .receipt-total { min-width: 0; display: grid; grid-template-columns: 1.25fr 1fr 1fr; align-items: center; gap: 1mm; padding: .5mm 1mm; border: 3px solid #000; }
  .receipt-total > div { min-width: 0; display: grid; justify-items: center; gap: .6mm; text-align: center; }
  .receipt-total span { font-size: 8pt; }
  .receipt-total strong { max-width: 100%; overflow-wrap: anywhere; font-size: 10.5pt; }
  .receipt-total .total-lbp { font-size: 15pt; }
  .amount-words { min-height: 3mm; font-size: 8pt; }
  .statement-footer { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 2mm; font-size: 8pt; }
  .signature-box { flex: 0 0 26mm; height: 6mm; border: 1px solid #000; }
  .office-title { text-align: center; font-size: 9pt; }
  .office-code { display: grid; justify-items: center; gap: .4mm; padding-bottom: .5mm; border-bottom: 1px solid #000; }
  .office-code .subscriber-barcode { width: 37mm; height: 7mm; }
  .office-code strong { font-size: 10pt; }
  .office-code span { font-size: 8pt; }
  .office-rows { min-height: 0; display: flex; flex-direction: column; }
  .office-row { padding: .55mm 0; font-size: 8pt; }
  .office-row strong { max-width: 64%; }
  .barcode-fallback { font-weight: 700; direction: ltr; }
  h1 { font-size: 16px; line-height: 1.15; color: #102a43; }
  h2 { font-size: 13px; line-height: 1.2; margin-top: 1px; font-weight: 650; color: #102a43; }
  .muted { color: #52616f; font-size: 9px; line-height: 1.25; }
  .r { text-align: right; }
  .money-pair { display: inline-grid; justify-items: end; line-height: 1.05; white-space: nowrap; }
  .money-secondary { color: #52616f; font-size: 8px; font-weight: 400; }
  .mono { font-family: ui-monospace, monospace; font-size: 10px; }
  .receipt-header { border-bottom: 1.5px solid #1c5d79; padding-bottom: 3px; margin-bottom: 4px; }
  .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 8px; font-size: 9px; line-height: 1.25; margin-bottom: 3px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9px; line-height: 1.2; }
  th { text-align: left; border-bottom: 1px solid #cbd5df; padding: 2px 3px; font-size: 8px; color: #405261; }
  td { padding: 2px 3px; border-bottom: 1px solid #e8edf1; overflow-wrap: anywhere; }
  tfoot td { font-weight: 500; }
  .total td { font-weight: 700; font-size: 10px; border-top: 1.5px solid #1c5d79; color: #102a43; }
  .paid td { color: #075e45; font-weight: 700; text-align: center; background: #edf8f3; }
  .foot { margin-top: 4px; text-align: center; }
  @media print {
    @page { size: 210mm 98mm; margin: 4mm; }
    body { background: #fff; padding: 0; }
    .receipt { width: 100%; max-width: none; border: none; margin: 0; padding: 0; }
    article.receipt.utility-bill { display: grid; width: 202mm; height: 90mm; max-width: 202mm; border: 0; padding: 0; }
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
  .receipt-preview { font-family: Arial, "IBM Plex Sans Arabic", sans-serif; color: #000; }
  .receipt-preview .receipt { background: #fff; width: 100%; max-width: 210mm; margin: 0 auto 16px; padding: 4mm; border: 1px solid #d9e0e6; font-size: 8pt; }
  .receipt-preview article.receipt.utility-bill { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 1fr); width: 100%; max-width: var(--receipt-content-width, 202mm); height: auto; min-height: 0; aspect-ratio: var(--receipt-ratio-width, 202) / var(--receipt-ratio-height, 90); padding: 0; overflow: hidden; }
  .receipt-preview .statement-main { min-width: 0; min-height: 0; padding: 2mm 2.5mm; display: flex; flex-direction: column; gap: 0; }
  .receipt-preview .statement-office { min-width: 0; min-height: 0; padding: 2mm 2mm 1.5mm; border-right: 2px dashed #000; display: flex; flex-direction: column; gap: 1mm; }
  .receipt-preview .statement-header { display: grid; grid-template-columns: 1fr 1.2fr 1fr; align-items: center; gap: 1mm; padding-bottom: .6mm; border-bottom: 2px solid #000; }
  .receipt-preview .statement-company { min-width: 0; overflow-wrap: anywhere; }
  .receipt-preview .statement-company h1 { font-size: 13pt; line-height: 1.05; }
  .receipt-preview .statement-phones { direction: ltr; unicode-bidi: isolate; font-size: 8pt; line-height: 1.15; }
  .receipt-preview .statement-heading { min-width: 0; text-align: center; display: grid; gap: .7mm; }
  .receipt-preview .statement-heading strong { font-size: 9.5pt; line-height: 1.15; }
  .receipt-preview .statement-heading span { font-size: 8pt; }
  .receipt-preview .statement-code { min-width: 0; display: grid; justify-items: center; gap: .4mm; direction: ltr; }
  .receipt-preview .subscriber-barcode { display: block; width: 42mm; height: 5mm; shape-rendering: crispEdges; }
  .receipt-preview .statement-code strong { font-size: 9pt; }
  .receipt-preview .statement-details { min-width: 0; display: grid; grid-template-columns: 1.5fr 1fr; gap: 2mm; }
  .receipt-preview .statement-details:not(.has-electricity) { grid-template-columns: 1fr; }
  .receipt-preview .subscriber-details, .receipt-preview .electricity-details { min-width: 0; }
  .receipt-preview .detail-row, .receipt-preview .office-row { min-width: 0; display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; padding: 0; border-bottom: 1px solid #ccc; }
  .receipt-preview .detail-row strong, .receipt-preview .office-row strong { min-width: 0; max-width: 72%; overflow-wrap: anywhere; text-align: left; }
  .receipt-preview .reading-boxes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8mm; }
  .receipt-preview .reading-box { min-width: 0; padding: .4mm; border: 1px solid #000; display: grid; justify-items: center; gap: .2mm; }
  .receipt-preview .reading-box span { font-size: 8pt; }
  .receipt-preview .reading-box strong { font-size: 11pt; line-height: 1; }
  .receipt-preview .reading-used { border-width: 2px; }
  .receipt-preview .reading-used strong { font-size: 12pt; }
  .receipt-preview .charge-rows { min-width: 0; display: grid; align-content: start; }
  .receipt-preview .statement-row { min-width: 0; display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; padding: 0; line-height: 1.05; border-bottom: 1px solid #ccc; }
  .receipt-preview .statement-row span { min-width: 0; overflow-wrap: anywhere; }
  .receipt-preview .statement-row strong { white-space: nowrap; }
  .receipt-preview .statement-subtotal { font-weight: 700; border-bottom: 1px solid #000; }
  .receipt-preview .receipt-total { min-width: 0; display: grid; grid-template-columns: 1.25fr 1fr 1fr; align-items: center; gap: 1mm; padding: .5mm 1mm; border: 3px solid #000; }
  .receipt-preview .receipt-total > div { min-width: 0; display: grid; justify-items: center; gap: .6mm; text-align: center; }
  .receipt-preview .receipt-total span { font-size: 8pt; }
  .receipt-preview .receipt-total strong { max-width: 100%; overflow-wrap: anywhere; font-size: 10.5pt; }
  .receipt-preview .receipt-total .total-lbp { font-size: 15pt; }
  .receipt-preview .amount-words { min-height: 3mm; font-size: 8pt; }
  .receipt-preview .statement-footer { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 2mm; font-size: 8pt; }
  .receipt-preview .signature-box { flex: 0 0 26mm; height: 6mm; border: 1px solid #000; }
  .receipt-preview .office-title { text-align: center; font-size: 9pt; }
  .receipt-preview .office-code { display: grid; justify-items: center; gap: .4mm; padding-bottom: .5mm; border-bottom: 1px solid #000; }
  .receipt-preview .office-code .subscriber-barcode { width: 37mm; height: 7mm; }
  .receipt-preview .office-code strong { font-size: 10pt; }
  .receipt-preview .office-code span, .receipt-preview .office-row { font-size: 8pt; }
  .receipt-preview .office-rows { min-height: 0; display: flex; flex-direction: column; }
  .receipt-preview .office-row { padding: .55mm 0; }
  .receipt-preview .office-row strong { max-width: 64%; }
  .receipt-preview .barcode-fallback { font-weight: 700; direction: ltr; }
  .receipt-preview h1 { font-size: 16px; line-height: 1.15; color: #102a43; }
  .receipt-preview h2 { font-size: 13px; line-height: 1.2; margin-top: 1px; font-weight: 650; color: #102a43; }
  .receipt-preview .muted { color: #52616f; font-size: 9px; line-height: 1.25; }
  .receipt-preview .r { text-align: right; }
  .receipt-preview table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 9px; line-height: 1.2; }
  .receipt-preview th { text-align: left; border-bottom: 1px solid #cbd5df; padding: 2px 3px; font-size: 8px; color: #405261; }
  .receipt-preview td { padding: 2px 3px; border-bottom: 1px solid #e8edf1; overflow-wrap: anywhere; }
  .receipt-preview .total td { font-weight: 700; font-size: 10px; border-top: 1.5px solid #1c5d79; color: #102a43; }
  .receipt-preview .paid td { color: #075e45; font-weight: 700; text-align: center; background: #edf8f3; }
  .receipt-preview .foot { margin-top: 4px; text-align: center; }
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
