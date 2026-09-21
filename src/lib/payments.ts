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
    let t = map.get(p.currency);
    if (!t) {
      t = { currency: p.currency, pending: 0, approved: 0, total: 0 };
      map.set(p.currency, t);
    }
    t[p.status] += p.amount;
    t.total += p.amount;
  }
  // Stable, readable order: USD first, then alphabetical.
  return [...map.values()].sort((a, b) =>
    a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency),
  );
}
