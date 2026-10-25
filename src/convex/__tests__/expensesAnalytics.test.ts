import { describe, expect, it } from "vitest";
import { expensesByCategory } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, never>) => Promise<unknown> };

function fixture(expenses: Row[] = [], categories: Row[] = [], role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    expenses,
    expenseCategories: categories,
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          take: async (limit: number) => selected.slice(0, limit),
        };
        return cursor;
      },
    },
  };
  return ctx;
}

const invoke = (ctx: unknown) =>
  (expensesByCategory as unknown as Handler)._handler(ctx, {});

describe("bounded expenses-by-category analytics", () => {
  it("aggregates only USD expenses and returns the six largest categories", async () => {
    const categories = [
      { _id: "category-a", tenantId: "tenant-a", name: "Rent" },
      { _id: "category-b", tenantId: "tenant-a", name: "Transport" },
    ];
    const expenses = [
      { _id: "expense-a", tenantId: "tenant-a", categoryId: "category-a", amount: 1_000, currency: "USD" },
      { _id: "expense-b", tenantId: "tenant-a", categoryId: "category-a", amount: 500, currency: "USD" },
      { _id: "expense-c", tenantId: "tenant-a", categoryId: "category-b", amount: 90_000, currency: "LBP" },
      { _id: "expense-d", tenantId: "tenant-a", categoryId: "category-b", amount: 700, currency: "USD" },
      { _id: "foreign", tenantId: "tenant-b", categoryId: "category-a", amount: 99_999, currency: "USD" },
    ];

    await expect(invoke(fixture(expenses, categories))).resolves.toEqual({
      available: true,
      categories: [{ name: "Rent", amount: 1_500 }, { name: "Transport", amount: 700 }],
    });
  });

  it("returns unavailable instead of a partial category chart above its expense cap", async () => {
    const expenses = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `expense-${index}`, tenantId: "tenant-a", categoryId: "category-a", amount: 100, currency: "USD",
    }));
    await expect(invoke(fixture(expenses))).resolves.toEqual({
      available: false,
      reason: "history_limit",
      categories: [],
    });
  });

  it("rejects foreign category associations and unsafe amounts", async () => {
    const foreignCategoryExpense = [{
      _id: "expense-a", tenantId: "tenant-a", categoryId: "category-b", amount: 100, currency: "USD",
    }];
    await expect(invoke(fixture(foreignCategoryExpense, [
      { _id: "category-b", tenantId: "tenant-b", name: "Foreign" },
    ]))).resolves.toMatchObject({ available: false, reason: "invalid_data" });

    const invalidAmount = [{
      _id: "expense-a", tenantId: "tenant-a", categoryId: "category-a", amount: Number.NaN, currency: "USD",
    }];
    await expect(invoke(fixture(invalidAmount, [
      { _id: "category-a", tenantId: "tenant-a", name: "Rent" },
    ]))).resolves.toMatchObject({ available: false, reason: "invalid_data" });
  });

  it("keeps the customer response empty without reading expenses", async () => {
    const ctx = fixture([], [], "customer");
    await expect(invoke(ctx)).resolves.toEqual({ available: true, categories: [] });
  });

  it.each(["collector", "field_operator"])(
    "denies %s access to expense-derived dashboard analytics",
    async (role) => {
      await expect(invoke(fixture([], [], role))).rejects.toThrow(/Forbidden/);
    },
  );
});
