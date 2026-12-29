/**
 * Money helpers. All Convex amounts are integer cents — never floats.
 */

export interface CurrencyTotal {
  currency: string;
  total: number; // integer cents
}

/**
 * Sum amounts per currency — currencies are never added together (matching
 * expenseTotalsByCurrency on the web). USD listed first, then alphabetical.
 */
export function totalsByCurrency(
  rows: { amount: number; currency: string }[],
): CurrencyTotal[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(r.currency, (map.get(r.currency) ?? 0) + r.amount);
  }
  return [...map.entries()]
    .map(([currency, total]) => ({ currency, total }))
    .sort((a, b) =>
      a.currency === "USD"
        ? -1
        : b.currency === "USD"
          ? 1
          : a.currency.localeCompare(b.currency),
    );
}

/**
 * "£1,234 · $56" — each currency total shown side by side, never summed.
 * Falls back to "$0" when there is nothing to show (USD is the platform's
 * default display currency).
 */
export function formatTotals(totals: CurrencyTotal[]): string {
  return (
    totals.map((t) => formatMoney(t.total, t.currency)).join(" · ") || "$0"
  );
}

/** Display unpaid bill amounts without treating unlike currencies as additive. */
export function formatBillBalance(bills: { dueAmount: number; currency: string }[]): string {
  return formatTotals(totalsByCurrency(
    bills.filter((bill) => bill.dueAmount > 0).map((bill) => ({
      amount: bill.dueAmount,
      currency: bill.currency,
    })),
  ));
}

export function formatMoney(cents: number, currency: string): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const symbol = currency === "LBP" ? "£" : "$";
  return `${sign}${symbol}${whole.toLocaleString("en-US")}${frac === "00" ? "" : `.${frac}`}`;
}

export function formatBillMoney(
  cents: number,
  currency: string,
  usdToLbpRate?: number,
  displayCurrency: "USD" | "LBP" = "LBP",
  savedUsdCents?: number,
): string {
  if (currency !== "LBP" || !usdToLbpRate || !Number.isFinite(usdToLbpRate)) {
    return formatMoney(cents, currency);
  }
  const lbp = formatMoney(cents, "LBP");
  const usd = formatMoney(savedUsdCents ?? Math.round(cents / usdToLbpRate), "USD");
  return displayCurrency === "USD" ? `${usd} · ${lbp}` : `${lbp} · ${usd}`;
}

/**
 * Parse a human-entered amount into integer cents.
 * Accepts "12", "12.5", "12.50", "1,250.75". Returns null when invalid.
 */
export function parseAmountToCents(input: string): number | null {
  const cleaned = input.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const cents =
    Number(whole) * 100 + Number((frac + "00").slice(0, 2) || "0");
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** Compact month label: `2026-09` → "Sep 2026". */
export function monthLabel(year: number, month: number): string {
  const names = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${names[Math.min(Math.max(month, 1), 12) - 1]} ${year}`;
}

/** "3 min ago" style relative time for feed rows. */
export function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
