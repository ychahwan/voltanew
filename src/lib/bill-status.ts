/**
 * Derived bill status model (UI only — the DB keeps open|partial|paid|void).
 *
 * The screen shows six states:
 * - Due            → nothing has been paid yet (or payments exist but none
 *                    approved AND none pending — i.e. the bill is untouched).
 * - Partially paid → some money has been approved, balance remains.
 * - Payment pending→ full total is reserved (approved+pending == total) but
 *                    the bill is not yet marked paid (approval/confirmation
 *                    still outstanding).
 * - Paid           → payment confirmed and the bill is fully closed.
 * - Overdue        → due date passed and balance remains (derived, not stored).
 * - Cancelled      → bill was voided/cancelled.
 */

export type BillDisplayState =
  | "due"
  | "partially_paid"
  | "payment_pending"
  | "paid"
  | "overdue"
  | "cancelled";

export interface BillLike {
  status: "open" | "partial" | "paid" | "void";
  total: number;
  dueDate?: number;
  paidAmount?: number;
  pendingAmount?: number;
  dueAmount?: number;
}

/** True when the bill still has a remaining balance and its due date passed. */
export function isBillOverdueLike(b: BillLike, now: number = Date.now()): boolean {
  if (b.status === "paid" || b.status === "void") return false;
  if (!b.dueDate || now <= b.dueDate) return false;
  const due = b.dueAmount ?? Math.max(0, b.total - (b.paidAmount ?? 0));
  return due > 0;
}

/**
 * The display state of a bill, in priority order: terminal states first
 * (cancelled/paid), then overdue (a balance bill past its due date), then
 * the payment-progress states. Payment pending wins over partially paid
 * when approved + pending together reserve the full total — that is the
 * "everything submitted, awaiting approval/confirmation" case. It also
 * covers the brief race where approved payments already cover the total
 * but the bill row is not yet flipped to paid (the old "Settling" state).
 */
export function billDisplayState(b: BillLike, now: number = Date.now()): BillDisplayState {
  if (b.status === "void") return "cancelled";
  if (b.status === "paid") return "paid";
  const paid = b.paidAmount ?? 0;
  const pending = b.pendingAmount ?? 0;
  const due = b.dueAmount ?? Math.max(0, b.total - paid);
  if (isBillOverdueLike(b, now)) return "overdue";
  if (due === 0 && (paid > 0 || pending > 0)) return "payment_pending";
  if (pending > 0 && paid + pending >= b.total) return "payment_pending";
  if (paid > 0) return "partially_paid";
  return "due";
}

/**
 * Filterable status: the four stored lifecycle states only. Overdue and
 * "awaiting approval" are orthogonal flags (see isBillOverdueLike /
 * isBillAwaitingApproval) so a bill can be e.g. partially paid AND overdue
 * and still match the "Partially paid" filter.
 */
export type BillFilterStatus = "due" | "partially_paid" | "paid" | "cancelled";

export const BILL_FILTER_STATUSES: readonly BillFilterStatus[] = [
  "due",
  "partially_paid",
  "paid",
  "cancelled",
];

export function billFilterStatus(b: BillLike): BillFilterStatus {
  if (b.status === "void") return "cancelled";
  if (b.status === "paid") return "paid";
  return (b.paidAmount ?? 0) > 0 ? "partially_paid" : "due";
}

/** True when an unsettled bill has collections waiting for admin approval. */
export function isBillAwaitingApproval(b: BillLike): boolean {
  if (b.status === "paid" || b.status === "void") return false;
  return (b.pendingAmount ?? 0) > 0;
}

/**
 * True when a bill is due or partially paid and has no collections awaiting
 * approval. Overdue does not matter here: overdue due/partial bills remain
 * uncollected. Bills that are paid, void, or have pending collections are
 * excluded.
 */
export function isBillUncollected(b: BillLike): boolean {
  const status = billFilterStatus(b);
  if (status !== "due" && status !== "partially_paid") return false;
  return !isBillAwaitingApproval(b);
}

/** Badge classes per display state (Tailwind, dark-mode aware). */
export const BILL_DISPLAY_STATE_STYLE: Record<BillDisplayState, string> = {
  due: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  partially_paid:
    "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  payment_pending:
    "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  paid: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  overdue: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  cancelled: "bg-muted text-muted-foreground line-through",
};

/** i18n keys per display state (English strings are the keys). */
export const BILL_DISPLAY_STATE_LABEL: Record<BillDisplayState, string> = {
  due: "Due",
  partially_paid: "Partially paid",
  payment_pending: "Payment pending",
  paid: "Paid",
  overdue: "Overdue",
  cancelled: "Cancelled",
};

/**
 * Overdue ageing: how long past its due date an unpaid bill is, in buckets
 * of 1–7 / 8–30 / 31–60 / 60+ days (the classic utility ageing report).
 */
export type OverdueAgeBucket = "d7" | "d30" | "d60" | "d60p";

/** Bucket for a past-due date, or null when not (yet) overdue. */
export function overdueAgeBucket(
  dueDate: number | undefined,
  now: number = Date.now(),
): OverdueAgeBucket | null {
  if (!dueDate || now <= dueDate) return null;
  const days = Math.floor((now - dueDate) / 86_400_000);
  if (days <= 7) return "d7";
  if (days <= 30) return "d30";
  if (days <= 60) return "d60";
  return "d60p";
}

/** i18n keys per ageing bucket (English strings are the keys). */
export const OVERDUE_AGE_LABEL: Record<OverdueAgeBucket, string> = {
  d7: "1–7 days",
  d30: "8–30 days",
  d60: "31–60 days",
  d60p: "60+ days",
};

/** Badge classes per ageing bucket (deepest red = oldest debt). */
export const OVERDUE_AGE_STYLE: Record<OverdueAgeBucket, string> = {
  d7: "bg-rose-100/70 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  d30: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300",
  d60: "bg-rose-200 text-rose-900 dark:bg-rose-900/70 dark:text-rose-200",
  d60p: "bg-rose-600 text-white dark:bg-rose-700 dark:text-white",
};

/** Solid fill classes per ageing bucket, for proportion bars (Overview). */
export const OVERDUE_AGE_BAR: Record<OverdueAgeBucket, string> = {
  d7: "bg-rose-300",
  d30: "bg-rose-400",
  d60: "bg-rose-500",
  d60p: "bg-rose-600",
};

export interface OverdueAgeingBucket {
  bucket: OverdueAgeBucket;
  count: number;
  amount: number;
}

/**
 * Group overdue bills (remaining balance, due date passed) into ageing
 * buckets. Returns the overall count/amount plus per-bucket entries ordered
 * freshest → oldest. Bills that are paid/void or not yet due are ignored.
 */
export function summarizeOverdueAgeing(
  bills: BillLike[],
  now: number = Date.now(),
): { count: number; amount: number; buckets: OverdueAgeingBucket[] } {
  const acc = new Map<OverdueAgeBucket, OverdueAgeingBucket>();
  let count = 0;
  let amount = 0;
  for (const b of bills) {
    if (b.status === "paid" || b.status === "void") continue;
    const bucket = overdueAgeBucket(b.dueDate, now);
    if (!bucket) continue;
    const due = b.dueAmount ?? Math.max(0, b.total - (b.paidAmount ?? 0));
    if (due <= 0) continue;
    const entry = acc.get(bucket) ?? { bucket, count: 0, amount: 0 };
    entry.count += 1;
    entry.amount += due;
    acc.set(bucket, entry);
    count += 1;
    amount += due;
  }
  const order: OverdueAgeBucket[] = ["d7", "d30", "d60", "d60p"];
  return {
    count,
    amount,
    buckets: order
      .map((k) => acc.get(k))
      .filter((e): e is OverdueAgeingBucket => e !== undefined),
  };
}
