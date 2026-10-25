import { describe, expect, it, vi } from "vitest";
import { balancesForPage, detail, directoryPage, get, list, myProfile, nextCode, quickSearch, withMeta, readingsPage, paymentHistoryPage } from "../clients";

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
      query: vi.fn((): unknown => {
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
      let filters: Record<string, unknown> = {};
      const cursor = {
        withIndex: (_index: string, select?: (q: unknown) => unknown) => {
          filters = {};
          const q = {
            eq: (field: string, value: unknown) => {
              filters[field] = value;
              return q;
            },
          };
          select?.(q);
          return cursor;
        },
        take: async () => {
          const foreignClient = { _id: "client-b", tenantId: "tenant-b", userId: "user-a", balanceDue: 100 };
          return filters.tenantId === foreignClient.tenantId && filters.userId === foreignClient.userId
            ? [foreignClient]
            : [];
        },
      };
      return {
        ...cursor,
      };
    });
    await expect(invoke(list, ctx, {})).resolves.toEqual([]);
  });

  it.each([
    ["list", list, {}],
    ["withMeta", withMeta, {}],
    ["directoryPage", directoryPage, { paginationOpts: { numItems: 25, cursor: null } }],
    ["balancesForPage", balancesForPage, { clientIds: ["client-a"] }],
    ["get", get, { id: "client-a" }],
    ["detail", detail, { id: "client-a" }],
    ["readingsPage", readingsPage, { clientId: "client-a", paginationOpts: { numItems: 25, cursor: null } }],
    ["paymentHistoryPage", paymentHistoryPage, { clientId: "client-a", paginationOpts: { numItems: 25, cursor: null } }],
    ["quickSearch", quickSearch, { q: "cl" }],
    ["nextCode", nextCode, {}],
  ])("denies %s to users with no recognized role", async (_name, fn, args) => {
    const { ctx } = fixture(undefined);
    await expect(invoke(fn, ctx, args)).rejects.toThrow(/role/);
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it("denies an unexpected role rather than treating it as staff", async () => {
    const { ctx } = fixture("billing_superuser");
    await expect(invoke(list, ctx, {})).rejects.toThrow(/no recognized role/);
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
      await expect(invoke(readingsPage, ctx, {
        clientId: "client-a", paginationOpts: { numItems: 25, cursor: null },
      })).rejects.toThrow(/Forbidden/);
      await expect(invoke(paymentHistoryPage, ctx, {
        clientId: "client-a", paginationOpts: { numItems: 25, cursor: null },
      })).rejects.toThrow(/Forbidden/);
      expect(dbGet).not.toHaveBeenCalledWith("client-a");
      expect(ctx.db.query).not.toHaveBeenCalled();
    },
  );

  it.each(["field_operator", "collector"])(
    "denies %s access to the Clients directory and its bulk balance reader",
    async (role) => {
      const { ctx } = fixture(role);
      const pageArgs = { paginationOpts: { numItems: 25, cursor: null } };
      await expect(invoke(list, ctx, {})).rejects.toThrow(/Forbidden/);
      await expect(invoke(withMeta, ctx, {})).rejects.toThrow(/Forbidden/);
      await expect(invoke(directoryPage, ctx, pageArgs)).rejects.toThrow(/Forbidden/);
      await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a"] })).rejects.toThrow(/Forbidden/);
      expect(ctx.db.query).not.toHaveBeenCalled();
    },
  );

  it("denies field operators the collector client-search endpoint", async () => {
    const { ctx } = fixture("field_operator");
    await expect(invoke(quickSearch, ctx, { q: "cl" })).rejects.toThrow(/Forbidden/);
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it.each(["collector", "field_operator", "customer"])(
    "denies %s access to the client-code sequence endpoint before querying",
    async (role) => {
      const { ctx } = fixture(role);
      await expect(invoke(nextCode, ctx, {})).rejects.toThrow(/Forbidden/);
      expect(ctx.db.query).not.toHaveBeenCalled();
    },
  );
});
