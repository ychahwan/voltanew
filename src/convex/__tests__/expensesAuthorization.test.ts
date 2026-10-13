import { describe, expect, it, vi } from "vitest";
import { list, listCategories, summary } from "../expenses";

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
      const q = { eq: () => q };
      select(q);
      return cursor;
    },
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
      for (const fn of [list, listCategories, summary]) {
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
