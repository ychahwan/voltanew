// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("tenant-scoped task title search", () => {
  it("finds matching tasks outside the first chronological page", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Task search", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Other task search", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      for (let index = 0; index < 65; index += 1) {
        await ctx.db.insert("tasks", {
          tenantId, title: `Routine inspection ${index}`, status: "todo", priority: "low",
          creatorId: adminId, createdAt: index,
        });
      }
      const targetId = await ctx.db.insert("tasks", {
        tenantId, title: "Replace transformer fuse", status: "todo", priority: "high",
        creatorId: adminId, createdAt: 66,
      });
      await ctx.db.insert("tasks", {
        tenantId: otherTenantId, title: "Replace transformer fuse", status: "todo", priority: "high",
        creatorId: adminId, createdAt: 67,
      });
      return { adminId, targetId };
    });

    const page = await t.withIdentity({ subject: adminId }).query(api.tasks.listPage, {
      kind: "tenant",
      search: "transformer fuse",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(page.page.map((task) => task._id)).toEqual([targetId]);
    expect(page.isDone).toBe(true);
  });
});
