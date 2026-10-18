/**
 * Aggregations over collected payments (TDD: covered by payments.test.ts).
 * Rejected payments never count toward totals.
 */
export interface PaymentLike {
  amount: number; // integer cents
  currency: string;
  status: "pending" | "approved" | "rejected";
}

export interface CurrencyTotals {
  currency: string;
  pending: number;
  approved: number;
  total: number;
}

export function paymentTotals(payments: PaymentLike[]): CurrencyTotals[] {
  const map = new Map<string, CurrencyTotals>();
  for (const p of payments) {
    if (p.status === "rejected") continue;
    if (!Number.isSafeInteger(p.amount) || p.amount <= 0) {
      throw new Error("Payment amount must be positive safe integer cents");
    }
    let t = map.get(p.currency);
    if (!t) {
      t = { currency: p.currency, pending: 0, approved: 0, total: 0 };
      map.set(p.currency, t);
    }
    const statusTotal = t[p.status] + p.amount;
    const total = t.total + p.amount;
    if (!Number.isSafeInteger(statusTotal) || !Number.isSafeInteger(total)) {
      throw new Error("Payment total exceeds safe integer cents");
    }
    t[p.status] = statusTotal;
    t.total = total;
  }
  // Stable, readable order: USD first, then alphabetical.
  return [...map.values()].sort((a, b) =>
    a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency),
  );
}
