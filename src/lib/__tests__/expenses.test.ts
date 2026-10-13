import { describe, expect, it } from "vitest";
import {
  EXPENSE_TEMPLATE,
  expenseTotalsByCurrency,
  expensesByCategory,
  filterExpensesByPeriod,
  type ExpenseLike,
} from "../expenses";

const e = (over: Partial<ExpenseLike>): ExpenseLike => ({
  id: "x",
  categoryId: "cat",
  amount: 1000,
  currency: "USD",
  date: "2026-09-05",
  ...over,
});

describe("EXPENSE_TEMPLATE", () => {
  it("covers the predefined operating categories", () => {
    const names = EXPENSE_TEMPLATE.map((c) => c.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "Fuel",
        "Oil change",
        "Maintenance",
        "Equipment replacement",
        "Salaries",
      ]),
    );
  });

  it("gives every category an icon and color", () => {
    for (const c of EXPENSE_TEMPLATE) {
      expect(c.icon.length).toBeGreaterThan(0);
      expect(c.color.length).toBeGreaterThan(0);
    }
  });
});

describe("expenseTotalsByCurrency", () => {
  it("returns an empty array for no expenses", () => {
    expect(expenseTotalsByCurrency([])).toEqual([]);
  });

  it("sums per currency and counts entries", () => {
    const totals = expenseTotalsByCurrency([
      e({ id: "1", amount: 1500, currency: "USD" }),
      e({ id: "2", amount: 2000, currency: "USD" }),
      e({ id: "3", amount: 500000, currency: "LBP" }),
    ]);
    expect(totals).toEqual([
      { currency: "USD", total: 3500, count: 2 },
      { currency: "LBP", total: 500000, count: 1 },
    ]);
  });
});

describe("expensesByCategory", () => {
  it("aggregates totals and counts per category, largest first", () => {
    const rows = [
      e({ id: "1", categoryId: "fuel", amount: 4500 }),
      e({ id: "2", categoryId: "oil", amount: 1800 }),
      e({ id: "3", categoryId: "fuel", amount: 1000 }),
      e({ id: "4", categoryId: "other", amount: 9000, currency: "LBP" }),
    ];
    const byCat = expensesByCategory(rows);
    expect(byCat[0]).toEqual({ categoryId: "fuel", currency: "USD", total: 5500, count: 2 });
    expect(byCat[1]).toEqual({ categoryId: "oil", currency: "USD", total: 1800, count: 1 });
    expect(byCat[2]).toEqual({ categoryId: "other", currency: "LBP", total: 9000, count: 1 });
  });

  it("keeps same-category totals separate between currencies", () => {
    expect(expensesByCategory([
      e({ id: "usd", categoryId: "fuel", amount: 100, currency: "USD" }),
      e({ id: "lbp", categoryId: "fuel", amount: 900_000, currency: "LBP" }),
    ])).toEqual([
      { categoryId: "fuel", currency: "USD", total: 100, count: 1 },
      { categoryId: "fuel", currency: "LBP", total: 900_000, count: 1 },
    ]);
  });

  it("returns an empty array for no expenses", () => {
    expect(expensesByCategory([])).toEqual([]);
  });
});

describe("filterExpensesByPeriod", () => {
  it("filters by year and month", () => {
    const rows = [
      e({ id: "1", date: "2026-08-31" }),
      e({ id: "2", date: "2026-09-01" }),
      e({ id: "3", date: "2026-09-30" }),
      e({ id: "4", date: "2025-09-12" }),
    ];
    expect(filterExpensesByPeriod(rows, 2026, 9).map((r) => r.id)).toEqual([
      "2",
      "3",
    ]);
  });

  it("returns all rows when no period is given", () => {
    const rows = [e({ id: "1" }), e({ id: "2", date: "2025-01-01" })];
    expect(filterExpensesByPeriod(rows, undefined, undefined)).toHaveLength(2);
  });
});
