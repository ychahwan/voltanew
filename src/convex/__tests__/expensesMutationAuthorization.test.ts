import { describe, expect, it, vi } from "vitest";
import { create, remove, update } from "../expenses";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type Row = Record<string, unknown> & { _id: string };

function fixture(role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [
      { _id: "tenant-a", archived: false },
      { _id: "tenant-b", archived: false },
    ],
    expenseCategories: [
      { _id: "category-active", tenantId: "tenant-a", status: "active" },
      { _id: "category-archived", tenantId: "tenant-a", status: "archived" },
    ],
    expenses: [
      {
        _id: "expense-a",
        tenantId: "tenant-a",
        categoryId: "category-active",
        amount: 500,
        currency: "USD",
        date: "2026-10-10",
        recordedBy: "user-a",
        createdAt: 1,
      },
      {
        _id: "expense-b",
        tenantId: "tenant-b",
        categoryId: "category-active",
        amount: 700,
        currency: "USD",
        date: "2026-10-10",
        recordedBy: "user-b",
        createdAt: 1,
      },
    ],
    events: [],
  };
  const get = vi.fn(async (idOrTable: string, id?: string) =>
    Object.values(tables).flat().find((row) => row._id === (id ?? idOrTable)) ?? null,
  );
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const id = `${table}-new`;
    tables[table].push({ ...value, _id: id });
    return id;
  });
  const patch = vi.fn(async (tableOrId: string, idOrValue: string | Record<string, unknown>, value?: Record<string, unknown>) => {
    const id = value && typeof idOrValue === "string" ? idOrValue : tableOrId;
    const update = value ?? (typeof idOrValue === "string" ? {} : idOrValue);
    const row = Object.values(tables).flat().find((item) => item._id === id);
    if (!row) throw new Error("not found");
    Object.assign(row, update);
  });
  const removeRow = vi.fn(async (tableOrId: string, id?: string) => {
    const targetId = id ?? tableOrId;
    for (const rows of Object.values(tables)) {
      const index = rows.findIndex((row) => row._id === targetId);
      if (index >= 0) rows.splice(index, 1);
    }
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      insert,
      patch,
      delete: removeRow,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          first: async () => rows[0] ?? null,
          collect: async () => rows,
        };
        return cursor;
      },
    },
    runMutation: vi.fn(async () => undefined),
    storage: { delete: vi.fn(async () => undefined) },
  };
  return { ctx, tables, get, insert, patch, removeRow };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as unknown as Handler)._handler(ctx, args);
}

describe("expense mutation authorization and category integrity", () => {
  it("denies field operators from creating expenses before category access", async () => {
    const { ctx, get, insert } = fixture("field_operator");

    await expect(invoke(create, ctx, {
      categoryId: "category-active",
      amount: 100,
      currency: "USD",
      date: "2026-10-10",
    })).rejects.toThrow(/Forbidden/);

    expect(get).toHaveBeenCalledTimes(1); // authenticated caller only
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects cross-tenant updates and removals without writing", async () => {
    const updateFixture = fixture();
    await expect(invoke(update, updateFixture.ctx, {
      id: "expense-b",
      amount: 900,
    })).rejects.toThrow(/wrong tenant/);
    expect(updateFixture.patch).not.toHaveBeenCalled();

    const removeFixture = fixture();
    await expect(invoke(remove, removeFixture.ctx, { id: "expense-b" })).rejects.toThrow(/wrong tenant/);
    expect(removeFixture.removeRow).not.toHaveBeenCalled();
  });

  it("does not let an expense be reassigned to an archived category", async () => {
    const { ctx, patch } = fixture();

    await expect(invoke(update, ctx, {
      id: "expense-a",
      categoryId: "category-archived",
    })).rejects.toThrow(/Category is archived/);

    expect(patch).not.toHaveBeenCalled();
  });

  it("still allows editing an expense whose existing category was archived", async () => {
    const { ctx, tables, patch } = fixture();
    const expense = tables.expenses[0];
    expense.categoryId = "category-archived";

    await invoke(update, ctx, {
      id: "expense-a",
      categoryId: "category-archived",
      amount: 600,
    });

    expect(patch).toHaveBeenCalledOnce();
    expect(expense.amount).toBe(600);
  });

  it("records tenant-scoped, actor-attributed creation and deletion history", async () => {
    const createFixture = fixture();
    await invoke(create, createFixture.ctx, {
      categoryId: "category-active",
      amount: 1250,
      currency: "USD",
      date: "2026-10-11",
      status: "paid",
      description: "private receipt details",
      refCode: "sensitive-reference",
    });
    expect(createFixture.tables.events).toMatchObject([{
      tenantId: "tenant-a",
      type: "expense.created",
      entity: "expenses",
      entityId: "expenses-new",
      actorId: "user-a",
      summary: "Expense created: 1250 USD minor units, 2026-10-11, paid",
    }]);
    expect(JSON.stringify(createFixture.tables.events)).not.toContain("private receipt details");
    expect(JSON.stringify(createFixture.tables.events)).not.toContain("sensitive-reference");

    await invoke(remove, createFixture.ctx, { id: "expense-a" });
    expect(createFixture.tables.events).toHaveLength(2);
    expect(createFixture.tables.events[1]).toMatchObject({
      tenantId: "tenant-a",
      type: "expense.deleted",
      entityId: "expense-a",
      actorId: "user-a",
      summary: "Expense deleted: 500 USD minor units, 2026-10-10, pending",
    });
  });

  it("records the exact financial edit without copying free-text fields into history", async () => {
    const { ctx, tables } = fixture();
    await invoke(update, ctx, {
      id: "expense-a",
      amount: 600,
      currency: "LBP",
      date: "2026-10-12",
      description: "private updated details",
    });

    expect(tables.events).toHaveLength(1);
    expect(tables.events[0]).toMatchObject({
      tenantId: "tenant-a",
      type: "expense.updated",
      entityId: "expense-a",
      actorId: "user-a",
      summary: "Expense updated: amount 500 USD minor units → 600 LBP minor units; date 2026-10-10 → 2026-10-12; description changed",
    });
    expect(JSON.stringify(tables.events)).not.toContain("private updated details");
  });

  it("does not create history for denied cross-tenant mutations", async () => {
    const { ctx, tables } = fixture();
    await expect(invoke(update, ctx, { id: "expense-b", amount: 800 })).rejects.toThrow(/wrong tenant/);
    await expect(invoke(remove, ctx, { id: "expense-b" })).rejects.toThrow(/wrong tenant/);
    expect(tables.events).toHaveLength(0);
  });
});
