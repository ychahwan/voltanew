// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("bounded task dashboard summary runtime", () => {
  it("returns a tenant-scoped compact summary with exact open/overdue counts", async () => {
    const t = convexTest(schema, modules);
    const { adminId, assignedId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      const assignedId = await ctx.db.insert("users", { role: "field_operator", tenantId, name: "Operator" });
      const foreignCreatorId = await ctx.db.insert("users", {
        role: "field_operator", tenantId: otherTenantId, name: "Foreign operator",
      });
      const seedTask = (input: {
        taskTenantId: typeof tenantId;
        creatorId: typeof assignedId;
        assigneeId?: typeof assignedId;
        status: "todo" | "in_progress" | "done";
        dueDate?: string;
      }) => ctx.db.insert("tasks", {
        tenantId: input.taskTenantId,
        title: "Task",
        status: input.status,
        priority: "medium",
        creatorId: input.creatorId,
        assigneeId: input.assigneeId,
        dueDate: input.dueDate,
        createdAt: 1,
      });
      await seedTask({ taskTenantId: tenantId, creatorId: adminId, assigneeId: assignedId, status: "todo", dueDate: "2000-01-01" });
      await seedTask({ taskTenantId: tenantId, creatorId: adminId, status: "in_progress" });
      await seedTask({ taskTenantId: tenantId, creatorId: adminId, status: "done" });
      await seedTask({ taskTenantId: otherTenantId, creatorId: foreignCreatorId, status: "todo" });
      return { adminId, assignedId };
    });

    await expect(t.withIdentity({ subject: adminId }).query(api.tasks.dashboardSummary, {}))
      .resolves.toMatchObject({
        available: true,
        openCount: 2,
        overdueCount: 1,
        byAssignee: expect.arrayContaining([
          { name: "Operator", open: 1, todo: 1, inProg: 0 },
          { name: "Unassigned", open: 1, todo: 0, inProg: 1 },
        ]),
      });
    await expect(t.withIdentity({ subject: assignedId }).query(api.tasks.dashboardSummary, {}))
      .resolves.toMatchObject({ available: true, openCount: 1, overdueCount: 1 });
  });

  it("returns unavailable rather than a partial summary above 1,000 open tasks", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large Tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      for (let index = 0; index < 1_001; index += 1) {
        await ctx.db.insert("tasks", {
          tenantId,
          title: `Task ${index}`,
          status: "todo",
          priority: "low",
          creatorId: adminId,
          createdAt: index,
        });
      }
      return { adminId };
    });

    await expect(t.withIdentity({ subject: adminId }).query(api.tasks.dashboardSummary, {}))
      .resolves.toEqual({ available: false, openCount: 0, overdueCount: 0, byAssignee: [] });
  });
});
