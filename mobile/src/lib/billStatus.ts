/**
 * Customer-facing bill status (mobile "My bills" only — display only, the
 * database keeps open|partial|paid|void and always will).
 *
 * The approval workflow (collections pending admin review) is internal staff
 * business. When a bill's full total is already reserved — approved payments
 * settle it, or pending collections cover it and approval is simply still in
 * flight — the CLIENT must see "Paid", never an internal state like
 * "Payment pending". Mirrors the derived model in the web's
 * src/lib/bill-status.ts (billDisplayState), collapsed to the two cases a
 * customer cares about.
 */
export interface CustomerBillLike {
  status: "open" | "partial" | "paid" | "void";
  total: number;
  paidAmount?: number;
  pendingAmount?: number;
  dueAmount?: number;
}

/**
 * "open" → Due, "partial" → Partially paid (unchanged). "paid" AND every
 * "open" bill whose total is reserved by payments (approved, or pending
 * approval) collapse to "paid". Void stays "void" (rare edge; the server
 * already filters void bills out of this query).
 */
export function customerBillStatus(
  b: CustomerBillLike,
): "open" | "partial" | "paid" | "void" {
  if (b.status === "void") return "void";
  if (b.status === "paid") return "paid";
  const paid = b.paidAmount ?? 0;
  const pending = b.pendingAmount ?? 0;
  const due = b.dueAmount ?? Math.max(0, b.total - paid);
  // Approved payments already settle the bill (server just hasn't flipped
  // the row status yet — the old "Settling" race).
  if (due === 0 && (paid > 0 || pending > 0)) return "paid";
  // Total reserved by pending collections awaiting admin approval.
  if (pending > 0 && paid + pending >= b.total) return "paid";
  return b.status;
}

/**
 * Balance the customer sees on the "My bills" header card. A bill whose
 * status reads Paid contributes nothing to the outstanding balance — the
 * raw dueAmount may still count pending (unapproved) collections.
 */
export function customerOutstanding(
  bills: (CustomerBillLike & { currency: string })[],
): { dueAmount: number; currency: string }[] {
  return bills
    .filter((b) => customerBillStatus(b) !== "paid")
    .map((b) => ({
      dueAmount:
        b.dueAmount ?? Math.max(0, b.total - (b.paidAmount ?? 0)),
      currency: b.currency,
    }));
}
