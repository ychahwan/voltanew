import { describe, expect, it, vi } from "vitest";
import { detail, get, list, myProfile, quickSearch, withMeta } from "../clients";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role: string | undefined) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tenants = [{ _id: "tenant-a", archived: false }];
  const get = vi.fn(async (id: string) =>
    [...users, ...tenants].find((row) => row._id === id) ?? null,
  );
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      query: vi.fn((_table: string): unknown => {
        throw new Error("Unauthorized client query reached the database");
      }),
    },
  };
  return { ctx, get };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as Handler)._handler(ctx, args);
}

describe("client read authorization rejects unknown roles", () => {
  it("does not return a legacy linked client from another tenant to a customer", async () => {
    const { ctx } = fixture("customer");
    ctx.db.query.mockImplementation(() => {
      return {
        withIndex: () => ({
          first: async () => ({ _id: "client-b", tenantId: "tenant-b", userId: "user-a", balanceDue: 100 }),
        }),
      };
    });
    await expect(invoke(list, ctx, {})).resolves.toEqual([]);
  });

  it.each([
    ["list", list, {}],
    ["withMeta", withMeta, {}],
    ["get", get, { id: "client-a" }],
    ["detail", detail, { id: "client-a" }],
    ["quickSearch", quickSearch, { q: "cl" }],
  ])("denies %s to users with no recognized role", async (_name, fn, args) => {
    const { ctx } = fixture(undefined);
    await expect(invoke(fn, ctx, args)).rejects.toThrow(/role/);
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it("denies an unexpected role rather than treating it as staff", async () => {
    const { ctx } = fixture("billing_superuser");
    await expect(invoke(list, ctx, {})).rejects.toThrow(/recognized staff role/);
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it("does not expose the customer profile query to staff callers", async () => {
    const { ctx } = fixture("office_operator");
    await expect(invoke(myProfile, ctx, {})).resolves.toBeNull();
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it.each(["field_operator", "collector"])(
    "denies %s direct client records and financial detail before loading the client",
    async (role) => {
      const { ctx, get: dbGet } = fixture(role);
      await expect(invoke(get, ctx, { id: "client-a" })).rejects.toThrow(/Forbidden/);
      await expect(invoke(detail, ctx, { id: "client-a" })).rejects.toThrow(/Forbidden/);
      expect(dbGet).not.toHaveBeenCalledWith("client-a");
      expect(ctx.db.query).not.toHaveBeenCalled();
    },
  );
});
