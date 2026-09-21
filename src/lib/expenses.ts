/**
 * Pure expense helpers (TDD: covered by expenses.test.ts).
 *
 * Money is integer cents (same convention as billing). The predefined
 * template lives here so both the backend seeder and the UI agree on it.
 */
export interface ExpenseLike {
  id: string;
  categoryId: string;
  amount: number; // integer cents
  currency: string;
  date: string; // ISO date "YYYY-MM-DD"
}

export interface CategoryTemplate {
  name: string;
  icon: string; // lucide icon name key used by the Expenses page
  color: string; // tailwind-ish color token name
}

/**
 * Predefined expense template for a cable-TV / electricity distribution
 * business — the categories a tenant typically runs on. Tenants can add
 * their own categories on top; these are seeded once per tenant.
 */
export const EXPENSE_TEMPLATE: CategoryTemplate[] = [
  { name: "Fuel", icon: "Fuel", color: "amber" },
  { name: "Oil change", icon: "Droplets", color: "orange" },
  { name: "Maintenance", icon: "Wrench", color: "sky" },
  { name: "Equipment replacement", icon: "Package", color: "violet" },
  { name: "Switch replacement", icon: "Zap", color: "yellow" },
  { name: "Cable repair", icon: "Cable", color: "cyan" },
  { name: "Salaries", icon: "Users", color: "emerald" },
  { name: "Rent", icon: "Building2", color: "rose" },
  { name: "Transport", icon: "Truck", color: "indigo" },
  { name: "Other", icon: "CircleEllipsis", color: "slate" },
];

export interface CurrencyExpenseTotals {
  currency: string;
  total: number; // integer cents
  count: number;
}

/** Sum expenses per currency. USD listed first. */
export function expenseTotalsByCurrency(
  expenses: Pick<ExpenseLike, "amount" | "currency">[],
): CurrencyExpenseTotals[] {
  const map = new Map<string, CurrencyExpenseTotals>();
  for (const x of expenses) {
    let t = map.get(x.currency);
    if (!t) {
      t = { currency: x.currency, total: 0, count: 0 };
      map.set(x.currency, t);
    }
    t.total += x.amount;
    t.count += 1;
  }
  return [...map.values()].sort((a, b) =>
    a.currency === "USD"
      ? -1
      : b.currency === "USD"
        ? 1
        : a.currency.localeCompare(b.currency),
  );
}

export interface CategoryTotals {
  categoryId: string;
  total: number; // integer cents — currencies are never mixed in production
  count: number;
}

/** Aggregate per category, largest total first. */
export function expensesByCategory(expenses: ExpenseLike[]): CategoryTotals[] {
  const map = new Map<string, CategoryTotals>();
  for (const x of expenses) {
    let t = map.get(x.categoryId);
    if (!t) {
      t = { categoryId: x.categoryId, total: 0, count: 0 };
      map.set(x.categoryId, t);
    }
    t.total += x.amount;
    t.count += 1;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/** Keep expenses within a year/month period; pass undefined to skip a bound. */
export function filterExpensesByPeriod(
  expenses: ExpenseLike[],
  year?: number,
  month?: number,
): ExpenseLike[] {
  return expenses.filter((x) => {
    const [y, m] = x.date.split("-").map(Number);
    if (year !== undefined && y !== year) return false;
    if (month !== undefined && m !== month) return false;
    return true;
  });
}
