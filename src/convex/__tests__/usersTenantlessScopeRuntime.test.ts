// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("user directory tenant scope runtime", () => {
  it("returns bounded, disjoint cursor pages for directory browsing", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Paged tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      for (let index = 0; index < 31; index += 1) {
        await ctx.db.insert("users", { role: "customer", tenantId, name: `Paged user ${index}` });
      }
      return adminId;
    });
    const admin = t.withIdentity({ subject: adminId });
    const first = await admin.query(api.users.listPage, {
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(first.page).toHaveLength(10);
    expect(first.isDone).toBe(false);

    const second = await admin.query(api.users.listPage, {
      paginationOpts: { numItems: 10, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(10);
    expect(second.page.map((row) => row._id).some((id) => first.page.some((prior) => prior._id === id)))
      .toBe(false);
  });

  it("returns an exact tenant-only total for directories larger than the loaded page", async () => {
    const t = convexTest(schema, modules);
    const { tenantAdminId, platformAdminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Counted tenant", createdAt: 1 });
      const tenantAdminId = await ctx.db.insert("users", {
        role: "tenant_admin", tenantId, name: "Tenant admin",
      });
      await ctx.db.insert("users", {
        role: "platform_admin", tenantId, name: "Platform account in tenant context",
      });
      for (let index = 0; index < 1_000; index += 1) {
        await ctx.db.insert("users", {
          role: "customer", tenantId, name: `Tenant user ${index}`,
        });
      }
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      await ctx.db.insert("users", { role: "customer", tenantId: foreignTenantId });
      const platformAdminId = await ctx.db.insert("users", { role: "platform_admin" });
      return { tenantAdminId, platformAdminId };
    });

    await expect(t.withIdentity({ subject: tenantAdminId }).query(api.users.directoryCount, {}))
      .resolves.toEqual({ available: true, totalRecordCount: 1_001 });
    await expect(t.withIdentity({ subject: platformAdminId }).query(api.users.directoryCount, {}))
      .resolves.toEqual({ available: true, totalRecordCount: 1_004 });
  });

  it("denies tenant-less tenant admins while preserving platform overview access", async () => {
    const t = convexTest(schema, modules);
    const { orphanAdminId, platformAdminId, otherTenantUserId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Other tenant", createdAt: 1 });
      const orphanAdminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        name: "Orphan admin",
        phone: "+15550000001",
      });
      const platformAdminId = await ctx.db.insert("users", { role: "platform_admin", name: "Platform admin" });
      const otherTenantUserId = await ctx.db.insert("users", {
        role: "customer",
        tenantId,
        name: "Other tenant customer",
        phone: "+15550000002",
      });
      return { orphanAdminId, platformAdminId, otherTenantUserId };
    });

    await expect(t.withIdentity({ subject: orphanAdminId }).query(api.users.listPage, {
      paginationOpts: { numItems: 50, cursor: null },
    })).rejects.toThrow(/No tenant assigned/);

    const platformPage = await t.withIdentity({ subject: platformAdminId }).query(api.users.listPage, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(platformPage.page).toEqual(expect.arrayContaining([
      expect.objectContaining({ _id: otherTenantUserId, name: "Other tenant customer" }),
    ]));
  });

  it("searches tenant users by name, phone, and email without paging through unrelated accounts", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Search tenant", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Foreign search tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("users", {
          role: "customer", tenantId, name: `Unrelated ${index}`,
          phone: `+9617000${String(index).padStart(4, "0")}`,
        });
      }
      const targetId = await ctx.db.insert("users", {
        role: "customer", tenantId, name: "Nadia Searchable",
        phone: "+96131234567", email: "nadia@example.test",
      });
      await ctx.db.insert("users", {
        role: "customer", tenantId: otherTenantId, name: "Nadia Searchable",
        phone: "+96131234568", email: "nadia.foreign@example.test",
      });
      return { adminId, targetId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const pageArgs = { paginationOpts: { numItems: 50, cursor: null } };
    for (const search of ["Nadia Searchable", "+96131234567", "31", "nadia@example.test"]) {
      const result = await admin.query(api.users.listPage, { ...pageArgs, search });
      expect(result.page.map((row) => row._id)).toEqual([targetId]);
      expect(result.isDone).toBe(true);
    }
  });

  it("filters user roles before pagination for directory, name, and phone searches", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Role-filter tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign role-filter tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("users", {
          role: "customer", tenantId, name: `Customer ${index}`,
          phone: `+9617000${String(index).padStart(4, "0")}`,
        });
      }
      const targetId = await ctx.db.insert("users", {
        role: "collector", tenantId, name: "Target Collector", phone: "+96170123456",
      });
      await ctx.db.insert("users", {
        role: "collector", tenantId: foreignTenantId,
        name: "Target Collector", phone: "+96170123456",
      });
      return { adminId, targetId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const paginationOpts = { numItems: 10, cursor: null };

    const byRole = await admin.query(api.users.listPage, { role: "collector", paginationOpts });
    const byName = await admin.query(api.users.listPage, {
      role: "collector", search: "Target Collector", paginationOpts,
    });
    const byPhone = await admin.query(api.users.listPage, {
      role: "collector", search: "+96170123456", paginationOpts,
    });

    for (const result of [byRole, byName, byPhone]) {
      expect(result.page.map((row) => row._id)).toEqual([targetId]);
      expect(result.isDone).toBe(true);
    }
  });
});
