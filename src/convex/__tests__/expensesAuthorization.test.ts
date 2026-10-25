import { describe, expect, it, vi } from "vitest";
import {
  archiveCategory,
  createCategory,
  deleteCategory,
  ensureTemplate,
  list,
  listCategories,
  listPage,
  restoreTemplate,
  summary,
  updateCategory,
} from "../expenses";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role: string) {
  const user = { _id: "user-a", role, tenantId: "tenant-a" };
  const tenant = { _id: "tenant-a", archived: false };
  const get = vi.fn(async (id: string) =>
    [user, tenant].find((row) => row._id === id) ?? null,
  );
  const cursor = {
    withIndex: (_name: string, select: (q: unknown) => unknown) => {
      const q = { eq: () => q, gte: () => q };
      select(q);
      return cursor;
    },
    order: () => cursor,
    take: async () => [],
    paginate: async () => ({ page: [], isDone: true, continueCursor: "" }),
    collect: async () => [],
  };
  const query = vi.fn(() => cursor);
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: { get, query },
  };
  return { ctx, query };
}

async function invoke(fn: unknown, ctx: unknown) {
  return (fn as unknown as Handler)._handler(ctx, {});
}

describe("expense read authorization", () => {
  it.each(["field_operator", "collector", "customer"])(
    "denies %s from expense list, category, and summary endpoints before querying data",
    async (role) => {
      const { ctx, query } = fixture(role);
      for (const fn of [list, listPage, listCategories, summary]) {
        await expect(invoke(fn, ctx)).rejects.toThrow(/Forbidden/);
      }
      expect(query).not.toHaveBeenCalled();
    },
  );

  it.each(["tenant_admin", "office_operator"])(
    "preserves expense reads for the routed %s role",
    async (role) => {
      const { ctx } = fixture(role);
      await expect(invoke(list, ctx)).resolves.toEqual([]);
      await expect(invoke(listCategories, ctx)).resolves.toEqual([]);
      await expect(invoke(summary, ctx)).resolves.toEqual({
        available: true,
        day: 0,
        week: 0,
        month: 0,
        dayLbp: 0,
        weekLbp: 0,
        monthLbp: 0,
        currency: "USD",
      });
    },
  );
});

describe("expense category mutation authorization", () => {
  it.each(["field_operator", "collector", "customer"])(
    "denies %s from category management and template mutations before querying category data",
    async (role) => {
      const { ctx, query } = fixture(role);
      const settingsMutations = [
        [createCategory, { name: "Fuel" }],
        [updateCategory, { id: "category-a", name: "Fuel" }],
        [archiveCategory, { id: "category-a" }],
        [deleteCategory, { id: "category-a" }],
        [restoreTemplate, {}],
      ] as const;

      for (const [fn, args] of settingsMutations) {
        await expect(
          (fn as unknown as Handler)._handler(ctx, args),
        ).rejects.toThrow(/Forbidden/);
      }
      await expect(invoke(ensureTemplate, ctx)).rejects.toThrow(/Forbidden/);
      expect(query).not.toHaveBeenCalled();
    },
  );

  it("keeps office operators out of settings-level category mutations", async () => {
    const { ctx, query } = fixture("office_operator");

    await expect(
      (createCategory as unknown as Handler)._handler(ctx, { name: "Fuel" }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      (restoreTemplate as unknown as Handler)._handler(ctx, {}),
    ).rejects.toThrow(/Forbidden/);

    // Initial template seeding is intentionally available to the routed
    // expense managers, including office operators, and is a separate policy.
    expect(query).not.toHaveBeenCalled();
  });
});
