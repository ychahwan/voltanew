// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { makeFunctionReference, getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";

const authMocks = vi.hoisted(() => ({
  getAuthUserId: vi.fn(),
}));

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@convex-dev/auth/server")>()),
  ...authMocks,
}));

import { deleteUser } from "../users";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const deleteInternal = makeFunctionReference<"mutation">("users:deleteUserInternal");
const deleteAction = makeFunctionReference<"action">("users:deleteUser");
const registered = (fn: unknown) => (fn as Handler)._handler;

async function accountFixture() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const customerUserId = await ctx.db.insert("users", {
      role: "customer", tenantId, phone: "+96170000001",
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Customer", address: "Test", code: "CL-1", status: "active",
      balanceDue: 0, userId: customerUserId, createdAt: 1,
    });
    const billId = await ctx.db.insert("bills", {
      tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
      status: "open", createdAt: 1, updatedAt: 1,
    });
    const authAccountId = await ctx.db.insert("authAccounts", {
      userId: customerUserId, provider: "phonepassword", providerAccountId: "+96170000001",
      secret: "hashed-secret",
    });
    const sessionId = await ctx.db.insert("authSessions", {
      userId: customerUserId,
      expirationTime: 20_000,
    });
    const refreshTokenId = await ctx.db.insert("authRefreshTokens", {
      sessionId,
      expirationTime: 20_000,
    });
    const verificationCodeId = await ctx.db.insert("authVerificationCodes", {
      accountId: authAccountId, provider: "phonepassword", code: "hashed-code", expirationTime: 10_000,
    });
    return {
      tenantId, adminId, customerUserId, clientId, billId, authAccountId,
      sessionId, refreshTokenId, verificationCodeId,
    };
  });
  return { t, ids };
}

describe("user account deletion", () => {
  beforeEach(() => vi.clearAllMocks());

  it("archives and unlinks the related customer while preserving bills and auditing", async () => {
    const { t, ids } = await accountFixture();
    await t.mutation(deleteInternal, {
      userId: ids.customerUserId,
      actorId: ids.adminId,
      archiveCustomer: true,
    });

    const rows = await t.run(async (ctx) => ({
      user: await ctx.db.get(ids.customerUserId),
      client: await ctx.db.get(ids.clientId),
      bill: await ctx.db.get(ids.billId),
      authAccount: await ctx.db.get(ids.authAccountId),
      session: await ctx.db.get(ids.sessionId),
      refreshToken: await ctx.db.get(ids.refreshTokenId),
      verificationCode: await ctx.db.get(ids.verificationCodeId),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantId)).collect(),
    }));
    expect(rows.user).toBeNull();
    expect(rows.client).toMatchObject({ status: "archived" });
    expect(rows.client).not.toHaveProperty("userId");
    expect(rows.bill).toMatchObject({ total: 100, status: "open" });
    expect(rows.authAccount).toBeNull();
    expect(rows.session).toBeNull();
    expect(rows.refreshToken).toBeNull();
    expect(rows.verificationCode).toBeNull();
    expect(rows.events.map((event) => event.type)).toEqual(expect.arrayContaining([
      "client.status_changed", "user.deleted",
    ]));
  });

  it("runs the public delete action through its real Convex internal calls", async () => {
    const { t, ids } = await accountFixture();
    authMocks.getAuthUserId.mockResolvedValue(ids.adminId);

    const result = await t.action(deleteAction, {
      userId: ids.customerUserId,
      archiveCustomer: true,
    });

    expect(result).toEqual({ deleted: true, customerArchived: true });
    const rows = await t.run(async (ctx) => ({
      user: await ctx.db.get(ids.customerUserId),
      client: await ctx.db.get(ids.clientId),
      bill: await ctx.db.get(ids.billId),
      account: await ctx.db.get(ids.authAccountId),
      session: await ctx.db.get(ids.sessionId),
      refreshToken: await ctx.db.get(ids.refreshTokenId),
    }));
    expect(rows.user).toBeNull();
    expect(rows.client).toMatchObject({ status: "archived" });
    expect(rows.client).not.toHaveProperty("userId");
    expect(rows.bill).toMatchObject({ total: 100, status: "open" });
    expect(rows.account).toBeNull();
    expect(rows.session).toBeNull();
    expect(rows.refreshToken).toBeNull();
  });

  it("denies a cross-tenant request through the public action before account cleanup", async () => {
    const { t, ids } = await accountFixture();
    const foreignUserId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      return await ctx.db.insert("users", { role: "customer", tenantId });
    });
    authMocks.getAuthUserId.mockResolvedValue(ids.adminId);

    await expect(t.action(deleteAction, {
      userId: foreignUserId,
      archiveCustomer: false,
    })).rejects.toThrow(/another tenant/);

    await expect(t.run((ctx) => ctx.db.get(foreignUserId))).resolves.not.toBeNull();
  });

  it("rejects account deletion after tenant deletion starts before revoking sessions", async () => {
    const { t, ids } = await accountFixture();
    const platformAdminId = await t.run((ctx) => ctx.db.insert("users", {
      role: "platform_admin",
    }));
    await t.run((ctx) => ctx.db.patch(ids.tenantId, { deletionStartedAt: 20 }));
    authMocks.getAuthUserId.mockResolvedValue(platformAdminId);

    await expect(t.action(deleteAction, {
      userId: ids.customerUserId,
      archiveCustomer: false,
    })).rejects.toThrow(/workspace is being permanently deleted/);

    await expect(t.run((ctx) => ctx.db.get(ids.customerUserId))).resolves.not.toBeNull();
  });

  it("enforces the tenant deletion lock in the internal mutation", async () => {
    const { t, ids } = await accountFixture();
    await t.run((ctx) => ctx.db.patch(ids.tenantId, { deletionStartedAt: 20 }));

    await expect(t.mutation(deleteInternal, {
      userId: ids.customerUserId,
      actorId: ids.adminId,
      archiveCustomer: false,
    })).rejects.toThrow(/workspace is being permanently deleted/);
    await expect(t.run((ctx) => ctx.db.get(ids.customerUserId))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(ids.clientId))).resolves.toMatchObject({ status: "active" });
  });

  it("deletes only the user account and leaves the customer active and unlinked", async () => {
    const { t, ids } = await accountFixture();
    await t.mutation(deleteInternal, {
      userId: ids.customerUserId,
      actorId: ids.adminId,
      archiveCustomer: false,
    });
    const client = await t.run((ctx) => ctx.db.get(ids.clientId));
    expect(client).toMatchObject({ status: "active" });
    expect(client).not.toHaveProperty("userId");
  });

  it("fails closed before writes when one session exceeds the refresh-token budget", async () => {
    const { t, ids } = await accountFixture();
    await t.run(async (ctx) => {
      for (let index = 0; index < 501; index++) {
        await ctx.db.insert("authRefreshTokens", {
          sessionId: ids.sessionId,
          expirationTime: 20_000,
        });
      }
    });

    await expect(t.mutation(deleteInternal, {
      userId: ids.customerUserId,
      actorId: ids.adminId,
      archiveCustomer: true,
    })).rejects.toThrow(/too much session history/);

    const rows = await t.run(async (ctx) => ({
      user: await ctx.db.get(ids.customerUserId),
      client: await ctx.db.get(ids.clientId),
      session: await ctx.db.get(ids.sessionId),
      account: await ctx.db.get(ids.authAccountId),
      tokens: await ctx.db.query("authRefreshTokens")
        .withIndex("sessionId", (q) => q.eq("sessionId", ids.sessionId))
        .take(600),
    }));
    expect(rows.user).not.toBeNull();
    expect(rows.client).toMatchObject({ status: "active", userId: ids.customerUserId });
    expect(rows.session).not.toBeNull();
    expect(rows.account).not.toBeNull();
    expect(rows.tokens).toHaveLength(502);
  });

  it("fails closed before writes when the account has too many sessions", async () => {
    const { t, ids } = await accountFixture();
    await t.run(async (ctx) => {
      for (let index = 0; index < 50; index++) {
        await ctx.db.insert("authSessions", {
          userId: ids.customerUserId,
          expirationTime: 20_000,
        });
      }
    });

    await expect(t.mutation(deleteInternal, {
      userId: ids.customerUserId,
      actorId: ids.adminId,
      archiveCustomer: false,
    })).rejects.toThrow(/too many active sessions/);

    await expect(t.run((ctx) => ctx.db.get(ids.customerUserId))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(ids.clientId))).resolves.toMatchObject({ status: "active" });
  });

  it("rejects cross-tenant deletion without changing the target", async () => {
    const { t, ids } = await accountFixture();
    const foreignUserId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      return await ctx.db.insert("users", { role: "customer", tenantId });
    });
    await expect(t.mutation(deleteInternal, {
      userId: foreignUserId,
      actorId: ids.adminId,
      archiveCustomer: false,
    })).rejects.toThrow(/another tenant/);
    await expect(t.run((ctx) => ctx.db.get(foreignUserId))).resolves.not.toBeNull();
  });

  it("checks action authorization before delegating deletion", async () => {
    authMocks.getAuthUserId.mockResolvedValue("admin");
    const ctx = {
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        const name = getFunctionName(ref);
        if (name === "users:meInternal") return { _id: "admin", role: "tenant_admin", tenantId: "tenant-a" };
        if (name === "users:getUserForAdmin") return { _id: "foreign", role: "customer", tenantId: "tenant-b" };
        throw new Error(`Unexpected query ${name}`);
      },
      runMutation: vi.fn(),
    };
    await expect(registered(deleteUser)(ctx, {
      userId: "foreign",
      archiveCustomer: false,
    })).rejects.toThrow(/another tenant/);
    expect(ctx.runMutation).not.toHaveBeenCalled();
  });

  it("delegates authorized deletion to the bounded transactional mutation", async () => {
    authMocks.getAuthUserId.mockResolvedValue("admin");
    const actionCtx = {
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        const name = getFunctionName(ref);
        if (name === "users:meInternal") return { _id: "admin", role: "tenant_admin", tenantId: "tenant-a" };
        if (name === "users:getUserForAdmin") return {
          _id: "customer-user", role: "customer", tenantId: "tenant-a", phone: "+96170000001",
        };
        if (name === "tenantAdmin:getTenantInternal") return { _id: "tenant-a", archived: false };
        throw new Error(`Unexpected query ${name}`);
      },
      runMutation: async (ref: Parameters<typeof getFunctionName>[0], args: Record<string, unknown>) => {
        expect(getFunctionName(ref)).toBe("users:deleteUserInternal");
        return { deleted: true, customerArchived: args.archiveCustomer === true };
      },
    };
    const result = await registered(deleteUser)(actionCtx, {
      userId: "customer-user",
      archiveCustomer: true,
    });
    expect(result).toEqual({ deleted: true, customerArchived: true });
  });

  it("does not delegate deletion of the last tenant administrator", async () => {
    authMocks.getAuthUserId.mockResolvedValue("platform-admin");
    const actionCtx = {
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        const name = getFunctionName(ref);
        if (name === "users:meInternal") return { _id: "platform-admin", role: "platform_admin" };
        if (name === "users:getUserForAdmin") return {
          _id: "only-tenant-admin", role: "tenant_admin", tenantId: "tenant-a",
        };
        if (name === "tenantAdmin:getTenantInternal") return { _id: "tenant-a", archived: false };
        if (name === "users:countTenantAdminsForDeletion") return 1;
        throw new Error(`Unexpected query ${name}`);
      },
      runMutation: vi.fn(),
    };
    await expect(registered(deleteUser)(actionCtx, {
      userId: "only-tenant-admin",
      archiveCustomer: false,
    })).rejects.toThrow(/last tenant administrator/);
    expect(actionCtx.runMutation).not.toHaveBeenCalled();
  });

  it("preserves at least one tenant administrator under concurrent deletion", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Admin race", createdAt: 1 });
      const platformAdminId = await ctx.db.insert("users", { role: "platform_admin" });
      const firstAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const secondAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      return { platformAdminId, firstAdminId, secondAdminId, tenantId };
    });

    const results = await Promise.allSettled([
      t.mutation(deleteInternal, {
        userId: ids.firstAdminId,
        actorId: ids.platformAdminId,
        archiveCustomer: false,
      }),
      t.mutation(deleteInternal, {
        userId: ids.secondAdminId,
        actorId: ids.platformAdminId,
        archiveCustomer: false,
      }),
    ]);

    const remainingAdmins = await t.run(async (ctx) =>
      ctx.db.query("users")
        .withIndex("by_tenant_role", (q) =>
          q.eq("tenantId", ids.tenantId).eq("role", "tenant_admin"),
        )
        .take(2),
    );
    expect(remainingAdmins.length).toBeGreaterThanOrEqual(1);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });
});
