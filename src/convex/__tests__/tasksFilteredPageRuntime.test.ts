// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Task filter A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Task filter B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA, name: "Admin" });
    const fieldA = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA, name: "Field" });
    const otherFieldA = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA, name: "Other field" });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB, name: "Foreign admin" });
    return { tenantA, tenantB, adminA, fieldA, otherFieldA, adminB };
  });
  return { t, ...ids };
}

describe("task filtered cursor feeds", () => {
  it("applies combined admin filters before pagination and counts the exact filtered feed", async () => {
    const { t, tenantA, tenantB, adminA, fieldA, adminB } = await setup();
    const taskIds = await t.run(async (ctx) => {
      const ids = [];
      for (let index = 0; index < 70; index += 1) {
        ids.push(await ctx.db.insert("tasks", {
          tenantId: tenantA,
          title: `Unmatched task ${index}`,
          status: "done",
          priority: "low",
          assigneeId: fieldA,
          creatorId: adminA,
          dueDate: "2040-02-02",
          createdAt: index,
        }));
      }
      for (let index = 0; index < 3; index += 1) {
        ids.push(await ctx.db.insert("tasks", {
          tenantId: tenantA,
          title: `Urgent inspection ${index}`,
          status: "todo",
          priority: "urgent",
          assigneeId: fieldA,
          creatorId: adminA,
          dueDate: "2040-02-02",
          createdAt: 100 + index,
        }));
      }
      await ctx.db.insert("tasks", {
        tenantId: tenantB,
        title: "Foreign urgent inspection",
        status: "todo",
        priority: "urgent",
        assigneeId: fieldA,
        creatorId: adminB,
        dueDate: "2040-02-02",
        createdAt: 200,
      });
      return ids;
    });
    const admin = t.withIdentity({ subject: adminA });
    const filters = {
      kind: "tenant" as const,
      status: "todo" as const,
      priority: "urgent" as const,
      dueDate: "2040-02-02",
      assigneeId: fieldA,
    };
    const countFilters = {
      status: filters.status,
      priority: filters.priority,
      dueDate: filters.dueDate,
      assigneeId: filters.assigneeId,
    };
    const first = await admin.query(api.tasks.listPage, {
      ...filters,
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.page.map((task) => task._id)).toHaveLength(2);
    expect(first.isDone).toBe(false);
    const second = await admin.query(api.tasks.listPage, {
      ...filters,
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    expect(second.page.map((task) => task._id)).toHaveLength(1);
    expect(new Set([...first.page, ...second.page].map((task) => task._id))).toEqual(
      new Set(taskIds.slice(-3)),
    );
    expect(second.isDone).toBe(true);
    await expect(admin.query(api.tasks.directoryCount, countFilters)).resolves.toEqual({ totalRecordCount: 3 });
  });

  it("filters unassigned tasks without widening a staff member's visible feed", async () => {
    const { t, tenantA, tenantB, adminA, fieldA, otherFieldA, adminB } = await setup();
    const createdIds = await t.run(async (ctx) => {
      const ids = [];
      for (let index = 0; index < 4; index += 1) {
        ids.push(await ctx.db.insert("tasks", {
          tenantId: tenantA,
          title: `Unassigned ${index}`,
          status: "todo",
          priority: index < 2 ? "high" : "low",
          creatorId: fieldA,
          dueDate: "2041-03-04",
          createdAt: index,
        }));
      }
      await ctx.db.insert("tasks", {
        tenantId: tenantA,
        title: "Assigned to another person",
        status: "todo",
        priority: "high",
        assigneeId: otherFieldA,
        creatorId: adminA,
        dueDate: "2041-03-04",
        createdAt: 20,
      });
      await ctx.db.insert("tasks", {
        tenantId: tenantB,
        title: "Foreign unassigned task",
        status: "todo",
        priority: "high",
        creatorId: adminB,
        dueDate: "2041-03-04",
        createdAt: 30,
      });
      return ids;
    });
    const field = t.withIdentity({ subject: fieldA });
    const filters = {
      kind: "created" as const,
      unassigned: true,
      priority: "high" as const,
      dueDate: "2041-03-04",
    };
    const countFilters = {
      priority: filters.priority,
      dueDate: filters.dueDate,
      unassigned: filters.unassigned,
    };
    const page = await field.query(api.tasks.listPage, {
      ...filters,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.page.map((task) => task._id)).toEqual(createdIds.slice(0, 2).reverse());
    await expect(field.query(api.tasks.directoryCount, countFilters)).resolves.toEqual({ totalRecordCount: 2 });

    const assignedOnly = await field.query(api.tasks.listPage, {
      kind: "assigned",
      assigneeId: otherFieldA,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(assignedOnly.page).toEqual([]);
  });
});
