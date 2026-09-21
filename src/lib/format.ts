import type { BillStatus, PaymentStatus } from "@/convex/schema";

/** cents -> "12.50 USD" display string */
export function fmtMoney(cents: number, currency = "USD"): string {
  const value = cents / 100;
  return `${value.toLocaleString("en-US", {
    minimumFractionDigits: currency === "LBP" ? 0 : 2,
    maximumFractionDigits: currency === "LBP" ? 0 : 2,
  })} ${currency}`;
}

/** parse user input "12.5" -> 1250 cents */
export function parseMoneyToCents(input: string): number {
  const s = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error(`Invalid amount: ${input}`);
  }
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function periodLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

export const BILL_STATUS_STYLE: Record<BillStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  open: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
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
