// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture(includePeerAdmin = true) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const peerAdmin = includePeerAdmin
      ? await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA })
      : null;
    const staffA = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const staffB = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantB });
    const platform = await ctx.db.insert("users", { role: "platform_admin" });
    const platformPeer = await ctx.db.insert("users", { role: "platform_admin" });
    return { tenantA, tenantB, adminA, peerAdmin, staffA, staffB, platform, platformPeer };
  });
  return { t, ids };
}

describe("users.changeRole", () => {
  it("lets a tenant admin promote a same-tenant staff member and records the change", async () => {
    const { t, ids } = await fixture();

    await t.withIdentity({ subject: ids.adminA }).mutation(api.users.changeRole, {
      userId: ids.staffA,
      role: "tenant_admin",
    });

    const rows = await t.run(async (ctx) => ({
      target: await ctx.db.get(ids.staffA),
      events: await ctx.db.query("events")
        .withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantA))
        .collect(),
    }));
    expect(rows.target?.role).toBe("tenant_admin");
    expect(rows.events).toContainEqual(expect.objectContaining({
      type: "user.role_changed",
      entityId: ids.staffA,
      actorId: ids.adminA,
      summary: "User role changed from collector to tenant_admin",
    }));
  });

  it("prevents a tenant admin from changing roles across tenants or changing their own role", async () => {
    const { t, ids } = await fixture();

    await expect(t.withIdentity({ subject: ids.adminA }).mutation(api.users.changeRole, {
      userId: ids.staffB,
      role: "customer",
    })).rejects.toThrow(/another tenant/);
    await expect(t.withIdentity({ subject: ids.adminA }).mutation(api.users.changeRole, {
      userId: ids.adminA,
      role: "collector",
    })).rejects.toThrow(/own role/);

    await expect(t.run((ctx) => ctx.db.get(ids.staffB))).resolves.toMatchObject({
      role: "office_operator",
      tenantId: ids.tenantB,
    });
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toHaveLength(0);
  });

  it("does not allow the last tenant administrator to be demoted", async () => {
    const { t, ids } = await fixture(false);

    await expect(t.withIdentity({ subject: ids.platform }).mutation(api.users.changeRole, {
      userId: ids.adminA,
      role: "collector",
    })).rejects.toThrow(/last tenant administrator/);

    const count = await t.run(async (ctx) => (await ctx.db.query("users")
      .withIndex("by_tenant_role", (q) => q.eq("tenantId", ids.tenantA).eq("role", "tenant_admin"))
      .take(2)).length);
    expect(count).toBe(1);
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toHaveLength(0);
  });

  it("lets a tenant admin demote a peer only while they remain a tenant admin", async () => {
    const { t, ids } = await fixture();
    if (!ids.peerAdmin) throw new Error("Expected a peer tenant admin");

    await t.withIdentity({ subject: ids.adminA }).mutation(api.users.changeRole, {
      userId: ids.peerAdmin,
      role: "office_operator",
    });

    await expect(t.run((ctx) => ctx.db.get(ids.adminA))).resolves.toMatchObject({ role: "tenant_admin" });
    await expect(t.run((ctx) => ctx.db.get(ids.peerAdmin!))).resolves.toMatchObject({ role: "office_operator" });
  });

  it("allows platform admins to manage tenant roles but never assign or edit platform admin", async () => {
    const { t, ids } = await fixture();
    const platform = t.withIdentity({ subject: ids.platform });

    await platform.mutation(api.users.changeRole, { userId: ids.staffB, role: "tenant_admin" });
    await expect(platform.mutation(api.users.changeRole, {
      userId: ids.staffB,
      role: "platform_admin",
    })).rejects.toThrow(/cannot be assigned/);
    await expect(platform.mutation(api.users.changeRole, {
      userId: ids.platformPeer,
      role: "tenant_admin",
    })).rejects.toThrow(/Platform administrator accounts/);

    await expect(t.run((ctx) => ctx.db.get(ids.staffB))).resolves.toMatchObject({
      role: "tenant_admin",
      tenantId: ids.tenantB,
    });
  });

  it("denies non-admin role changes", async () => {
    const { t, ids } = await fixture();
    const collector = await t.run((ctx) => ctx.db.insert("users", {
      role: "collector",
      tenantId: ids.tenantA,
    }));

    await expect(t.withIdentity({ subject: collector }).mutation(api.users.changeRole, {
      userId: ids.staffA,
      role: "office_operator",
    })).rejects.toThrow(/only admins/);
  });
});
