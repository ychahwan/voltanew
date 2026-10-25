import { describe, expect, it, vi } from "vitest";
import { createCategory, updateCategory } from "../expenses";

type Handler = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };
const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as unknown as Handler)._handler(ctx, args);

function fixture(withExpense = true) {
  const category = { _id: "category-a", tenantId: "tenant-a", name: "Fuel", icon: "Fuel", color: "amber", status: "active" };
  const expense = { _id: "expense-a", tenantId: "tenant-a", categoryId: "category-a", amount: 500, currency: "USD", date: "2026-10-10" };
  const duplicate = { _id: "category-b", tenantId: "tenant-a", name: "Transport", status: "active" };
  const patch = vi.fn(async (_id: string, values: Record<string, unknown>) => Object.assign(category, values));
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin-a" }) },
    db: {
      get: async (id: string) => id === "admin-a"
        ? { _id: "admin-a", role: "tenant_admin", tenantId: "tenant-a" }
        : id === "tenant-a" ? { _id: "tenant-a", archived: false }
        : id === "category-a" ? category : null,
      patch,
      query: (table: string) => {
        let result: Record<string, unknown> | null = null;
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = { eq: (field: string, value: unknown) => {
              if (table === "expenses" && field === "categoryId" && value === category._id && withExpense) result = expense;
              if (table === "expenseCategories" && field === "tenantId" && value === category.tenantId) result = null;
              if (table === "expenseCategories" && field === "name" && value === "Transport") result = duplicate;
              return q;
            } };
            select(q);
            return cursor;
          },
          first: async () => result,
        };
        return cursor;
      },
    },
  };
  return { ctx, category, patch };
}

describe("expense category history integrity", () => {
  it("prevents renaming a category used by historical expenses", async () => {
    const { ctx, patch } = fixture(true);
    await expect(invoke(updateCategory, ctx, { id: "category-a", name: "Diesel" })).rejects.toThrow(/cannot be renamed/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("allows an unused category to be renamed while preserving style updates", async () => {
    const { ctx, patch, category } = fixture(false);
    await invoke(updateCategory, ctx, { id: "category-a", name: "Diesel", color: "slate" });
    expect(patch).toHaveBeenCalledWith("category-a", { name: "Diesel", color: "slate" });
    expect(category.name).toBe("Diesel");
  });

  it("rejects duplicate category names", async () => {
    const { ctx, patch } = fixture(false);
    await expect(invoke(updateCategory, ctx, { id: "category-a", name: "Transport" })).rejects.toThrow(/already exists/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("rejects unrecognized icon values on category creation", async () => {
    const { ctx } = fixture(false);
    await expect(invoke(createCategory, ctx, { name: "Fuel", icon: "InjectedIcon" })).rejects.toThrow(/Unsupported expense category icon/);
  });
});
