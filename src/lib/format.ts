import type { BillStatus, PaymentStatus } from "../convex/schema";
import { convertMoney } from "./billing";

/** cents -> "12.50 USD" display string */
export function fmtMoney(cents: number, currency = "USD"): string {
  const value = cents / 100;
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  })} ${currency}`;
}

/** Display a new LBP bill and its generation-time USD equivalent together. */
export function fmtBillMoney(
  cents: number,
  currency: string,
  usdToLbpRate?: number,
  displayCurrency: "USD" | "LBP" = "LBP",
  savedUsdCents?: number,
): string {
  if (currency !== "LBP" || !usdToLbpRate || !Number.isFinite(usdToLbpRate)) {
    return fmtMoney(cents, currency);
  }
  const usdCents = savedUsdCents ?? convertMoney(cents, "LBP", "USD", usdToLbpRate);
  const lbp = fmtMoney(cents, "LBP");
  const usd = fmtMoney(usdCents, "USD");
  return displayCurrency === "USD" ? `${usd} · ${lbp}` : `${lbp} · ${usd}`;
}

/** Aggregate integer minor units only within the same currency. */
export function amountsByCurrency(
  rows: readonly { amount: number; currency: string }[],
): { currency: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.amount) || row.amount < 0) {
      throw new Error("Cannot display an invalid financial amount");
    }
    const next = (totals.get(row.currency) ?? 0) + row.amount;
    if (!Number.isSafeInteger(next)) {
      throw new Error("Currency total exceeds safe integer cents");
    }
    totals.set(row.currency, next);
  }
  return [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency));
}

/** Format independent currency totals as one label without adding currencies. */
export function formatAmountsByCurrency(
  rows: readonly { amount: number; currency: string }[],
  fallbackCurrency = "USD",
): string {
  const parts = amountsByCurrency(rows)
    .filter(({ amount }) => amount > 0)
    .map(({ amount, currency }) => fmtMoney(amount, currency));
  return parts.length > 0 ? parts.join(" · ") : fmtMoney(0, fallbackCurrency);
}

/** parse user input "12.5" -> 1250 cents */
export function parseMoneyToCents(input: string): number {
  const s = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error(`Invalid amount: ${input}`);
  }
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) {
    throw new Error("Amount is too large to represent safely in cents");
  }
  return cents;
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function periodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * Human due date, e.g. "Sep 20, 2026". Bills without a due date (generated
 * before the field existed) render an em dash.
 */
export function formatDueDate(dueDate?: number): string {
  if (!dueDate) return "—";
  return new Date(dueDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Overdue = past the due date and not fully covered by approved payments. */
export function isOverdue(
  dueDate: number | undefined,
  paidAmount?: number,
  dueAmount?: number,
): boolean {
  if (!dueDate || Date.now() <= dueDate) return false;
  if (dueAmount !== undefined) return dueAmount > 0;
  return (paidAmount ?? 0) === 0;
}

export const BILL_STATUS_STYLE: Record<BillStatus, string> = {
  open: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  partial: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  paid: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  void: "bg-muted text-muted-foreground line-through",
};

export const PAYMENT_STATUS_STYLE: Record<PaymentStatus, string> = {
  pending: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-300",
  rejected: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};

export const CABINET_STATUS_STYLE: Record<string, string> = {
  operational: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  maintenance: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  offline: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
