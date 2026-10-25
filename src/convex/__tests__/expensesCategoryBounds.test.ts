import { describe, expect, it, vi } from "vitest";
import { ensureTemplate, listCategories, restoreTemplate } from "../expenses";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(categoryCount: number, role = "tenant_admin") {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    users: [{ _id: "user-a", tenantId: "tenant-a", role }],
    tenants: [{ _id: "tenant-a", archived: false }],
    settings: [{ _id: "settings-a", tenantId: "tenant-a" }],
    expenseCategories: Array.from({ length: categoryCount }, (_, index) => ({
      _id: `category-${index}`,
      tenantId: "tenant-a",
      name: `Category ${index}`,
      status: "active",
    })),
  };
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const id = `${table}-new`;
    tables[table]?.push({ ...value, _id: id });
    return id;
  });
  const patch = vi.fn(async (id: string, value: Record<string, unknown>) => {
    const row = Object.values(tables).flat().find((item) => item._id === id);
    if (row) Object.assign(row, value);
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      insert,
      patch,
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
          unique: async () => rows[0] ?? null,
          take: async (count: number) => rows.slice(0, count),
        };
        return cursor;
      },
    },
  };
  return { ctx, tables, insert, patch };
}

const invoke = (fn: unknown, ctx: unknown) =>
  (fn as unknown as Handler)._handler(ctx, {});

describe("expense category directory bounds", () => {
  it("returns all categories at the supported limit", async () => {
    const { ctx, tables } = fixture(500);

    await expect(invoke(listCategories, ctx)).resolves.toHaveLength(500);
    expect(tables.expenseCategories).toHaveLength(500);
  });

  it("fails closed when the category directory exceeds its bound", async () => {
    const { ctx } = fixture(501);

    await expect(invoke(listCategories, ctx)).rejects.toThrow(/safe limit of 500/);
  });

  it("preflights category volume before seeding or restoring templates", async () => {
    for (const [handler, role] of [
      [ensureTemplate, "office_operator"],
      [restoreTemplate, "tenant_admin"],
    ] as const) {
      const { ctx, insert, patch } = fixture(501, role);

      await expect(invoke(handler, ctx)).rejects.toThrow(/safe limit of 500/);
      expect(insert).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
    }
  });
});
