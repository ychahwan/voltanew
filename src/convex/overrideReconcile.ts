/**
 * Pure reconciliation planner for bill status overrides (mark paid /
 * partially paid). Consumed by convex/bills.ts · overrideStatus.
 *
 * The invariant after applying the plan: approved payments on the bill
 * (real collections + auto-approved pendings + Office adjustments) equal
 * `target` exactly.
 *
 * Rules:
 * - REAL collections (recorded via the Collect flow) are never touched —
 *   only synthetic "Office adjustment" payments may be created, trimmed,
 *   or rejected.
 * - Pending collections are settled oldest-first: those that fit inside the
 *   target are approved (an admin status override doubles as the review),
 *   those that overshoot are rejected. Without this, approving a pending
 *   later would push the bill past its target.
 * - Adjustment inventory is reconciled newest-first (LIFO): excess is
 *   removed by rejecting whole adjustments, trimming the last one touched
 *   when a partial removal is needed. A shortfall inserts one new
 *   adjustment for the difference — never the full target again (this was
 *   the bug: marking paid after a partial override re-recorded the whole
 *   bill total).
 */

export type PaymentRef<TId extends string = string> = { id: TId; amount: number };

export type ReconcilePlan<TId extends string = string> = {
  /** pending payment ids that fit the target — approve them */
  approveIds: TId[];
  /** payment ids to reject (overshooting pendings + removed adjustments) */
  rejectIds: TId[];
  /** adjustments to shrink: patch amount down to newAmount (> 0) */
  trim: { id: TId; newAmount: number }[];
  /** amount for one new Office adjustment payment (0 = none needed) */
  insertAdjustment: number;
};

export function reconcileOverridePayments<TId extends string>(opts: {
  /** desired final approved total, in cents */
  target: number;
  /** approved non-adjustment payments (never modified) */
  realApproved: PaymentRef<TId>[];
  /** approved "Office adjustment" payments, newest first */
  adjustments: PaymentRef<TId>[];
  /** pending payments, oldest first */
  pendings: PaymentRef<TId>[];
}): ReconcilePlan<TId> {
  const { target, realApproved, adjustments, pendings } = opts;

  if (!Number.isSafeInteger(target) || target < 0) {
    throw new Error("Reconciliation target must be non-negative safe integer cents");
  }

  let approved = sumPaymentRefs(realApproved, "Approved payment history");
  const approveIds: TId[] = [];
  const rejectIds: TId[] = [];

  // Phase 1 — settle pendings against the target.
  for (const p of pendings) {
    assertPaymentRef(p, "Pending payment history");
    if (approved <= target && p.amount <= target - approved) {
      approveIds.push(p.id);
      approved += p.amount;
    } else {
      rejectIds.push(p.id);
    }
  }

  // Phase 2 — reconcile the adjustment inventory so approved == target.
  const needed = Math.max(0, target - approved);
  const adjSum = sumPaymentRefs(adjustments, "Office adjustment history");
  const insertAdjustment = Math.max(0, needed - adjSum);
  const trim: { id: TId; newAmount: number }[] = [];

  let excess = adjSum - needed;
  for (const a of adjustments) {
    if (excess <= 0) break;
    if (a.amount <= excess) {
      rejectIds.push(a.id);
      excess -= a.amount;
    } else {
      trim.push({ id: a.id, newAmount: a.amount - excess });
      excess = 0;
    }
  }

  return { approveIds, rejectIds, trim, insertAdjustment };
}

function sumPaymentRefs(refs: readonly PaymentRef[], label: string): number {
  let total = 0;
  for (const payment of refs) {
    assertPaymentRef(payment, label);
    total += payment.amount;
    if (!Number.isSafeInteger(total)) {
      throw new Error(`${label} exceeds safe integer cents`);
    }
  }
  return total;
}

function assertPaymentRef(payment: PaymentRef, label: string): void {
  if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
    throw new Error(`${label} contains an invalid amount`);
  }
}

/**
 * Payments the office machinery created on the client's behalf (as opposed
 * to money a collector physically received). The reopen path may reject
 * these when undoing an override; the reconcile phases never touch them.
 */
export const OFFICE_ADJUSTMENT_NOTE = "Office adjustment";
export const OFFICE_SETTLEMENT_NOTE = "Office settlement";

export function isSyntheticOfficePayment(note: string | undefined): boolean {
  return (
    note === OFFICE_ADJUSTMENT_NOTE || note === OFFICE_SETTLEMENT_NOTE
  );
}
