// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { modules } from "../test.setup";

const recordAdminAccountEvent = makeFunctionReference<"mutation">(
  "users:recordAdminAccountEventInternal",
);

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
    const officeA = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const targetA = await ctx.db.insert("users", {
      role: "field_operator",
      tenantId: tenantA,
      phone: "+10000000002",
    });
    return { tenantA, tenantB, adminA, adminB, officeA, targetA };
  });
  return { t, ids };
}

describe("admin account audit events", () => {
  it("records account creation without names, phone numbers, or credentials", async () => {
    const { t, ids } = await fixture();

    await t.mutation(recordAdminAccountEvent, {
      actorId: ids.adminA,
      targetId: ids.targetA,
      operation: "created",
    });

    const events = await t.run((ctx) => ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantA))
      .collect());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "user.created",
      entity: "users",
      entityId: ids.targetA,
      actorId: ids.adminA,
      summary: "User account created (role field_operator)",
    });
    expect(JSON.stringify(events)).not.toContain("+10000000002");
    expect(JSON.stringify(events)).not.toContain("password");
  });

  it("audits creation of a tenant-admin account", async () => {
    const { t, ids } = await fixture();
    const tenantAdmin = await t.run((ctx) => ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: ids.tenantA,
    }));

    await t.mutation(recordAdminAccountEvent, {
      actorId: ids.adminA,
      targetId: tenantAdmin,
      operation: "created",
    });

    const events = await t.run((ctx) => ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantA))
      .collect());
    expect(events).toContainEqual(expect.objectContaining({
      type: "user.created",
      entityId: tenantAdmin,
      actorId: ids.adminA,
      summary: "User account created (role tenant_admin)",
    }));
  });

  it("records password reset with no credential data", async () => {
    const { t, ids } = await fixture();

    await t.mutation(recordAdminAccountEvent, {
      actorId: ids.adminA,
      targetId: ids.targetA,
      operation: "password_reset",
    });

    const events = await t.run((ctx) => ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantA))
      .collect());
    expect(events[0]).toMatchObject({
      type: "user.password_reset",
      entityId: ids.targetA,
      actorId: ids.adminA,
      summary: "Temporary password reset; change required at next sign-in",
    });
    expect(JSON.stringify(events)).not.toContain("temporary-password");
  });

  it("denies cross-tenant and non-admin event requests without writing history", async () => {
    const { t, ids } = await fixture();

    await expect(t.mutation(recordAdminAccountEvent, {
      actorId: ids.adminA,
      targetId: ids.adminB,
      operation: "password_reset",
    })).rejects.toThrow(/another tenant/);
    await expect(t.mutation(recordAdminAccountEvent, {
      actorId: ids.officeA,
      targetId: ids.targetA,
      operation: "password_reset",
    })).rejects.toThrow(/only admins/);

    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(events).toHaveLength(0);
  });
});
