/**
 * Pure bill computation. (TDD: covered by billing.test.ts → computeBillLines)
 */
import {
  addMoney,
  applyPercentMoney,
  convertMoney,
  mulMoney,
  type Money,
} from "./billing";

export interface DraftLine {
  key: string;
  label: string;
  /** integer cents */
  unitPrice: Money;
  quantity: number;
  /** Currency of the configured price; generated bill amounts are canonical LBP. */
  currency?: "USD" | "LBP";
}

export interface BillLine {
  key: string;
  label: string;
  /** Canonical LBP cents used by payment and balance flows. */
  unitPrice: Money;
  quantity: number;
  /** Canonical LBP cents used by payment and balance flows. */
  amount: Money;
  sourceCurrency: "USD" | "LBP";
  unitPriceUsd: Money;
  amountUsd: Money;
}

export interface ComputeBillInput {
  lines: DraftLine[];
  /** kWh from this month's reading, null when none taken */
  kwh: number | null;
  /** price per kWh in cents, null when not configured */
  kwhRate: Money | null;
  /** fixed monthly electricity fee in cents, used when no consumption-based line applies */
  fixedKwhFee: Money | null;
  /**
   * TVA/VAT rate in percent (e.g. 10 = 10%). Optional — omitted/null/0 means
   * the tenant has VAT disabled and no VAT line is added at all.
   */
  vatRatePercent?: number | null;
  /** LBP paid for one USD; required to snapshot both bill currencies. */
  usdToLbpRate: number;
}

export interface ComputedBill {
  lines: BillLine[];
  kwh: number | null;
  /** net total before VAT — equals `total` when VAT is off */
  subTotal: Money;
  /** VAT amount in cents (0 when VAT is off) */
  vatAmount: Money;
  /** VAT rate applied, in percent (0 when off) */
  vatRatePercent: number;
  /** grand total payable = subTotal + vatAmount */
  total: Money;
  /** USD equivalent of the canonical LBP payable total. */
  totalUsd: Money;
}

export type BillServiceType = "tv" | "electricity" | "internet" | "mixed";

/**
 * What a bill (or any set of bill lines) charges for, derived from the line
 * keys used at generation time:
 * - `tv:` prefixed lines are cable TV fees
 * - `sw:` prefixed lines are electricity switch fees (fixed or consumption)
 * - `elec:` lines are legacy aggregate electricity fees emitted by
 *   `computeBillLines` when callers supply a tenant-level kWh/fixed fee
 *
 * Powers the Bills screen type filter (cable / electricity / mixed).
 */
export function billServiceTypeFromLines(
  lines: Array<{ key: string }>,
): BillServiceType {
  let hasInternet = false;
  let hasTv = false;
  let hasElec = false;
  for (const l of lines) {
    if (l.key === "vat") continue;
    if (l.key.startsWith("internet:")) hasInternet = true;
    else if (l.key.startsWith("tv:")) hasTv = true;
    else if (l.key.startsWith("sw:") || l.key.startsWith("elec:"))
      hasElec = true;
  }
  if (Number(hasTv) + Number(hasElec) + Number(hasInternet) > 1) return "mixed";
  if (hasInternet) return "internet";
  if (hasElec) return "electricity";
  return "tv";
}

export function computeBillLines(input: ComputeBillInput): ComputedBill {
  if (!Number.isFinite(input.usdToLbpRate) || input.usdToLbpRate <= 0) {
    throw new Error("USD → LBP exchange rate must be positive");
  }
  if (
    input.kwh !== null &&
    (!Number.isSafeInteger(input.kwh) || input.kwh < 0)
  ) {
    throw new Error(
      "Consumption must be a non-negative safe integer kWh value",
    );
  }
  for (const line of input.lines) {
    if (!Number.isFinite(line.quantity) || line.quantity < 0) {
      throw new Error("Bill line quantity must be finite and non-negative");
    }
    if (
      line.key.startsWith("sw:") &&
      line.key.endsWith(":kwh") &&
      !Number.isSafeInteger(line.quantity)
    ) {
      throw new Error(
        "Consumption line quantity must be a non-negative safe integer kWh value",
      );
    }
  }
  const toBillLine = (line: DraftLine): BillLine => {
    const sourceCurrency = line.currency ?? "LBP";
    const sourceAmount = mulMoney(line.unitPrice, line.quantity);
    return {
      key: line.key,
      label: line.label,
      quantity: line.quantity,
      sourceCurrency,
      unitPrice: convertMoney(line.unitPrice, sourceCurrency, "LBP", input.usdToLbpRate),
      amount: convertMoney(sourceAmount, sourceCurrency, "LBP", input.usdToLbpRate),
      unitPriceUsd: convertMoney(line.unitPrice, sourceCurrency, "USD", input.usdToLbpRate),
      amountUsd: convertMoney(sourceAmount, sourceCurrency, "USD", input.usdToLbpRate),
    };
  };
  const lines: BillLine[] = input.lines.map(toBillLine);

  let subTotal = lines.reduce((acc, l) => addMoney(acc, l.amount), 0);

  const consumptionLines = lines.filter(
    (line) => line.key.startsWith("sw:") && line.key.endsWith(":kwh"),
  );
  const switchConsumption = consumptionLines.reduce((sum, line) => {
    const next = sum + line.quantity;
    if (!Number.isSafeInteger(next))
      throw new Error("Bill consumption exceeds safe integer kWh");
    return next;
  }, 0);
  let kwh: number | null =
    consumptionLines.length > 0 ? switchConsumption : null;
  if (input.kwh !== null && input.kwhRate !== null) {
    kwh = input.kwh;
    const line = toBillLine({
      key: "elec:consumption",
      label: `Electricity consumption (${input.kwh} kWh)`,
      unitPrice: input.kwhRate,
      quantity: input.kwh,
      currency: "LBP",
    });
    lines.push(line);
    subTotal = addMoney(subTotal, line.amount);
  } else if (input.fixedKwhFee !== null) {
    const line = toBillLine({
      key: "elec:fixed",
      label: "Electricity (fixed fee)",
      unitPrice: input.fixedKwhFee,
      quantity: 1,
      currency: "LBP",
    });
    lines.push(line);
    subTotal = addMoney(subTotal, line.amount);
  }

  // ── TVA / VAT (optional) ─────────────────────────────────────────────────
  // Applied on the whole net subtotal, rounded half-up to the cent. Tenants
  // with VAT off (no rate / rate 0) get no VAT line and unchanged totals.
  const rate = input.vatRatePercent ?? 0;
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new Error("VAT rate must be between 0 and 100");
  }
  let vatAmount: Money = 0;
  if (rate > 0 && subTotal > 0) {
    vatAmount = applyPercentMoney(subTotal, rate);
    const line = toBillLine({
      key: "vat",
      label: `VAT / TVA (${rate}%)`,
      unitPrice: vatAmount,
      quantity: 1,
      currency: "LBP",
    });
    lines.push(line);
  }

  return {
    lines,
    kwh,
    subTotal,
    vatAmount,
    vatRatePercent: rate,
    total: addMoney(subTotal, vatAmount),
    totalUsd: convertMoney(
      addMoney(subTotal, vatAmount),
      "LBP",
      "USD",
      input.usdToLbpRate,
    ),
  };
}

/** A payment row as billing needs it (Convex payments docs fit; other statuses are ignored). */
export interface PaymentLike {
  billId: string;
  amount: number;
  status: "approved" | "pending" | string;
}

/** Per-bill approved/pending sums. */
export interface BillPaymentTotals {
  paidAmount: number;
  pendingAmount: number;
}

/**
 * Group payments by billId into approved/pending totals. Used by the bulk
 * list/analytics enrichment paths: one index scan of the tenant's payments
 * replaces a by_bill query per bill, which blew the per-function read cap on
 * large tenants. Pure — unit covered in bill-lines.test.ts.
 */
export function aggregatePaymentsByBill(
  payments: PaymentLike[],
): Map<string, BillPaymentTotals> {
  const byBill = new Map<string, BillPaymentTotals>();
  for (const p of payments) {
    if (p.status !== "approved" && p.status !== "pending") continue; // rejected etc.
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) {
      throw new Error("Payment amount must be positive safe integer cents");
    }
    const agg = byBill.get(p.billId) ?? { paidAmount: 0, pendingAmount: 0 };
    const next =
      (p.status === "approved" ? agg.paidAmount : agg.pendingAmount) + p.amount;
    if (!Number.isSafeInteger(next)) {
      throw new Error("Payment total exceeds safe integer cents");
    }
    if (p.status === "approved") agg.paidAmount = next;
    else agg.pendingAmount = next;
    if (!Number.isSafeInteger(agg.paidAmount + agg.pendingAmount)) {
      throw new Error("Combined payment total exceeds safe integer cents");
    }
    byBill.set(p.billId, agg);
  }
  return byBill;
}
