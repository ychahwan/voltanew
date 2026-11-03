interface BillPaymentState {
  status: string;
  total: number;
  paidAmount: number;
  pendingAmount: number;
}

/** Approved payments settle debt; pending payments reserve collection capacity. */
export function collectableBillAmount(bill: BillPaymentState): number {
  if (bill.status !== "open" && bill.status !== "partial") return 0;
  if (![bill.total, bill.paidAmount, bill.pendingAmount].every(
    (amount) => Number.isSafeInteger(amount) && amount >= 0,
  )) return 0;
  const approvedDue = Math.max(0, bill.total - bill.paidAmount);
  return Math.max(0, approvedDue - bill.pendingAmount);
}
