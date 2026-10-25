// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

describe("AI Analyst history cleanup bounds", () => {
  it("deletes tenant history in bounded cursor pages and preserves other tenants", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const foreignAdminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId: foreignTenantId,
      });
      for (let index = 0; index < 205; index += 1) {
        await ctx.db.insert("analystRuns", {
          tenantId,
          question: `Question ${index}`,
          status: "done",
          startedBy: adminId,
          createdAt: index,
        });
      }
      await ctx.db.insert("analystRuns", {
        tenantId: foreignTenantId,
        question: "Foreign question",
        status: "done",
        startedBy: foreignAdminId,
        createdAt: 1,
      });
      return { tenantId, adminId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.mutation(api.analyst.clearHistory, {});
    expect(first).toMatchObject({ removed: 100, hasMore: true });
    expect(first.cursor).toEqual(expect.any(String));

    const second = await asAdmin.mutation(api.analyst.clearHistory, { cursor: first.cursor ?? undefined });
    expect(second).toMatchObject({ removed: 100, hasMore: true });
    const third = await asAdmin.mutation(api.analyst.clearHistory, { cursor: second.cursor ?? undefined });
    expect(third).toEqual({ removed: 5, hasMore: false, cursor: null });

    await t.run(async (ctx) => {
      const remaining = await ctx.db
        .query("analystRuns")
        .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
        .collect();
      expect(remaining).toHaveLength(0);
      const foreign = await ctx.db.query("analystRuns").collect();
      expect(foreign).toHaveLength(1);
      expect(foreign[0].tenantId).not.toBe(tenantId);
    });
  });

  it("rejects non-admin callers before deleting tenant history", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, operatorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const operatorId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      await ctx.db.insert("analystRuns", {
        tenantId,
        question: "Retain me",
        status: "done",
        startedBy: operatorId,
        createdAt: 1,
      });
      return { tenantId, operatorId };
    });

    await expect(t.withIdentity({ subject: operatorId }).mutation(api.analyst.clearHistory, {}))
      .rejects.toThrow(/admins only/);
    await t.run(async (ctx) => {
      const remaining = await ctx.db
        .query("analystRuns")
        .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
        .collect();
      expect(remaining).toHaveLength(1);
    });
  });
});
