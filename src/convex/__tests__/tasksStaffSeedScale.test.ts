// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("task seed staff lookups at scale", () => {
  it("does not read a large customer directory to select task actors", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large tenant", createdAt: 1 });
      await ctx.db.insert("users", { tenantId, role: "tenant_admin", name: "Admin" });
      await ctx.db.insert("users", { tenantId, role: "field_operator", name: "Field" });
      await ctx.db.insert("users", { tenantId, role: "collector", name: "Collector" });
      await ctx.db.insert("users", { tenantId, role: "office_operator", name: "Office" });
      for (let index = 0; index < 1_200; index += 1) {
        await ctx.db.insert("users", { tenantId, role: "customer", name: `Customer ${index}` });
      }
      return tenantId;
    });

    await expect(t.mutation(internal.tasks.seedTasksInternal, { tenantId })).resolves.toEqual({ seeded: true });
    const tasks = await t.run((ctx) => ctx.db.query("tasks").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect());
    expect(tasks).toHaveLength(3);
    expect(tasks.every((task) => task.creatorId !== undefined)).toBe(true);
  });

  it("fails clearly instead of scanning an oversized zone assignment range", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large zone", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { tenantId, role: "tenant_admin" });
      for (let index = 0; index < 501; index += 1) {
        const userId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
        await ctx.db.insert("zoneStaffAssignments", {
          tenantId,
          zone: "North",
          userId,
          kind: "field",
          createdAt: index,
        });
      }
      return { tenantId, adminId };
    });

    await expect(t.withIdentity({ subject: adminId }).query(api.tasks.zoneFieldOperator, {
      tenantId,
      zone: "North",
    })).rejects.toThrow(/exceeds the default-assignee lookup limit/);
  });
});
