// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({ getAuthUserId: vi.fn() }));

vi.mock("@convex-dev/auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@convex-dev/auth/server")>()),
  ...authMocks,
}));

import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Workspace A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Workspace B", createdAt: 2 });
    const platformAdminId = await ctx.db.insert("users", { role: "platform_admin" });
    const tenantAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    return { tenantA, tenantB, platformAdminId, tenantAdminId };
  });
  return { t, ids };
}

describe("tenant archive authorization and audit", () => {
  beforeEach(() => vi.clearAllMocks());

  it("audits archive and restore transitions once, and makes repeated state requests idempotent", async () => {
    const { t, ids } = await setup();
    authMocks.getAuthUserId.mockResolvedValue(ids.platformAdminId);

    await t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantA, archived: true });
    const afterArchive = await t.run(async (ctx) => ({
      tenant: await ctx.db.get(ids.tenantA),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) =>
        q.eq("tenantId", ids.tenantA),
      ).collect(),
    }));
    expect(afterArchive.tenant?.archived).toBe(true);
    expect(afterArchive.tenant?.archivedAt).toBeTypeOf("number");
    expect(afterArchive.events).toMatchObject([{
      type: "tenant.archived",
      entity: "tenants",
      entityId: ids.tenantA,
      actorId: ids.platformAdminId,
      summary: "Workspace archived by platform administrator",
    }]);

    const archivedAt = afterArchive.tenant?.archivedAt;
    await t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantA, archived: true });
    const afterRepeat = await t.run(async (ctx) => ({
      tenant: await ctx.db.get(ids.tenantA),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) =>
        q.eq("tenantId", ids.tenantA),
      ).collect(),
    }));
    expect(afterRepeat.tenant?.archivedAt).toBe(archivedAt);
    expect(afterRepeat.events).toHaveLength(1);

    await t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantA, archived: false });
    const final = await t.run(async (ctx) => ({
      tenant: await ctx.db.get(ids.tenantA),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) =>
        q.eq("tenantId", ids.tenantA),
      ).order("desc").collect(),
    }));
    expect(final.tenant?.archived).toBe(false);
    expect(final.tenant?.archivedAt).toBeUndefined();
    expect(final.events.map((event) => event.type)).toEqual(["tenant.restored", "tenant.archived"]);
    expect(final.events.every((event) => event.actorId === ids.platformAdminId)).toBe(true);
  });

  it("rejects unauthenticated and tenant-admin archive attempts without changing tenant state", async () => {
    const { t, ids } = await setup();

    authMocks.getAuthUserId.mockResolvedValue(null);
    await expect(t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantB, archived: true }))
      .rejects.toThrow(/Not authenticated/);

    authMocks.getAuthUserId.mockResolvedValue(ids.tenantAdminId);
    await expect(t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantB, archived: true }))
      .rejects.toThrow(/platform admins only/);

    const unchangedTenant = await t.run((ctx) => ctx.db.get(ids.tenantB));
    expect(unchangedTenant?.archived).toBeUndefined();
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
  });

  it("rejects restoring a deletion-locked workspace without an audit event", async () => {
    const { t, ids } = await setup();
    authMocks.getAuthUserId.mockResolvedValue(ids.platformAdminId);
    await t.run((ctx) => ctx.db.patch(ids.tenantA, { archived: true, deletionStartedAt: 3 }));

    await expect(t.mutation(api.tenantAdmin.setArchived, { tenantId: ids.tenantA, archived: false }))
      .rejects.toThrow(/deletion is in progress/);
    await expect(t.run((ctx) => ctx.db.get(ids.tenantA)))
      .resolves.toMatchObject({ archived: true, deletionStartedAt: 3 });
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
  });
});
