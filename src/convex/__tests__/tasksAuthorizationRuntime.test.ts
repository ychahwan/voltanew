// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const tenantB = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 2,
    });
    const adminA = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantA,
    });
    const fieldA = await ctx.db.insert("users", {
      role: "field_operator",
      tenantId: tenantA,
    });
    const otherFieldA = await ctx.db.insert("users", {
      role: "field_operator",
      tenantId: tenantA,
    });
    const officeA = await ctx.db.insert("users", {
      role: "office_operator",
      tenantId: tenantA,
    });
    const customerA = await ctx.db.insert("users", {
      role: "customer",
      tenantId: tenantA,
    });
    const adminB = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantB,
    });
    const localTask = await ctx.db.insert("tasks", {
      tenantId: tenantA,
      title: "Local task",
      status: "todo",
      priority: "medium",
      creatorId: adminA,
      assigneeId: fieldA,
      createdAt: 1,
    });
    const foreignTask = await ctx.db.insert("tasks", {
      tenantId: tenantB,
      title: "Foreign task",
      status: "todo",
      priority: "medium",
      creatorId: adminB,
      createdAt: 2,
    });
    const localTemplate = await ctx.db.insert("taskTemplates", {
      tenantId: tenantA,
      name: "Local template",
      title: "Inspect local site",
      priority: "medium",
      triggerStatus: "maintenance",
      createdAt: 1,
    });
    const foreignTemplate = await ctx.db.insert("taskTemplates", {
      tenantId: tenantB,
      name: "Foreign template",
      title: "Inspect foreign site",
      priority: "high",
      triggerStatus: "offline",
      createdAt: 2,
    });
    return {
      adminA,
      fieldA,
      otherFieldA,
      officeA,
      customerA,
      localTask,
      foreignTask,
      localTemplate,
      foreignTemplate,
    };
  });
  return { t, ...ids };
}

describe("task authorization through public Convex endpoints", () => {
  it("rejects unauthenticated task reads, updates, and upload requests", async () => {
    const { t, localTask } = await setup();

    await expect(
      t.query(api.tasks.imageUrl, { id: localTask }),
    ).rejects.toThrow(/Not authenticated/);
    await expect(
      t.mutation(api.tasks.updateStatus, { id: localTask, status: "done" }),
    ).rejects.toThrow(/Not authenticated/);
    await expect(
      t.mutation(api.tasks.generateUploadUrl, { taskId: localTask }),
    ).rejects.toThrow(/Not authenticated/);
  });

  it("prevents an unrelated same-tenant operator from changing or deleting a task", async () => {
    const { t, otherFieldA, localTask } = await setup();
    const otherOperator = t.withIdentity({ subject: otherFieldA });

    await expect(
      otherOperator.mutation(api.tasks.updateStatus, {
        id: localTask,
        status: "done",
      }),
    ).rejects.toThrow(/cannot access this task/);
    await expect(
      otherOperator.mutation(api.tasks.remove, { id: localTask }),
    ).rejects.toThrow(/cannot access this task/);
    await expect(
      t.run(async (ctx) => ctx.db.get(localTask)),
    ).resolves.toMatchObject({ status: "todo" });
  });

  it("hides a foreign-tenant task from tenant administrators and rejects status changes", async () => {
    const { t, adminA, foreignTask } = await setup();
    const admin = t.withIdentity({ subject: adminA });

    await expect(
      admin.query(api.tasks.imageUrl, { id: foreignTask }),
    ).rejects.toThrow(/Task not found/);
    await expect(
      admin.mutation(api.tasks.updateStatus, {
        id: foreignTask,
        status: "done",
      }),
    ).rejects.toThrow(/Task not found/);
    await expect(
      t.run(async (ctx) => ctx.db.get(foreignTask)),
    ).resolves.toMatchObject({ status: "todo" });
  });

  it("allows the assigned operator to change status and the tenant admin to manage the task", async () => {
    const { t, adminA, fieldA, localTask } = await setup();

    await t.withIdentity({ subject: fieldA }).mutation(api.tasks.updateStatus, {
      id: localTask,
      status: "in_progress",
    });
    await t.withIdentity({ subject: adminA }).mutation(api.tasks.updateStatus, {
      id: localTask,
      status: "done",
    });
    await expect(
      t.run(async (ctx) => ctx.db.get(localTask)),
    ).resolves.toMatchObject({ status: "done" });
  });

  it("keeps template management tenant-admin-only and tenant-scoped", async () => {
    const { t, adminA, officeA, localTemplate, foreignTemplate } = await setup();
    const admin = t.withIdentity({ subject: adminA });
    const office = t.withIdentity({ subject: officeA });
    const templateArgs = {
      name: "New template",
      title: "Inspect site",
      priority: "medium" as const,
      triggerStatus: "maintenance",
    };

    await expect(office.mutation(api.tasks.createTemplate, templateArgs))
      .rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.tasks.updateTemplate, {
      id: localTemplate,
      name: "Office edit",
    })).rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.tasks.removeTemplate, { id: localTemplate }))
      .rejects.toThrow(/Forbidden/);
    await expect(admin.mutation(api.tasks.updateTemplate, {
      id: foreignTemplate,
      name: "Cross-tenant edit",
    })).rejects.toThrow(/Template not found/);
    await expect(admin.mutation(api.tasks.removeTemplate, { id: foreignTemplate }))
      .rejects.toThrow(/Template not found/);

    const ownTemplates = await admin.query(api.tasks.templateDirectory, {});
    expect(ownTemplates.map((template) => template._id)).toEqual([localTemplate]);
    await expect(t.run(async (ctx) => ctx.db.get(localTemplate)))
      .resolves.toMatchObject({ name: "Local template" });
    await expect(t.run(async (ctx) => ctx.db.get(foreignTemplate)))
      .resolves.toMatchObject({ name: "Foreign template" });
  });

  it("denies customer template access and rejects cross-tenant template task creation", async () => {
    const { t, adminA, customerA, localTemplate, foreignTemplate } = await setup();
    const admin = t.withIdentity({ subject: adminA });
    const customer = t.withIdentity({ subject: customerA });

    await expect(customer.query(api.tasks.templateDirectory, {})).resolves.toEqual([]);
    await expect(customer.mutation(api.tasks.createFromTemplate, {
      templateId: localTemplate,
    })).rejects.toThrow(/Forbidden/);
    await expect(admin.mutation(api.tasks.createFromTemplate, {
      templateId: foreignTemplate,
    })).rejects.toThrow(/Template not found/);
    await expect(t.run(async (ctx) => ctx.db.query("tasks").collect()))
      .resolves.toHaveLength(2);

    await expect(admin.mutation(api.tasks.createFromTemplate, {
      templateId: localTemplate,
    })).resolves.toBeDefined();
    await expect(t.run(async (ctx) => ctx.db.query("tasks").collect()))
      .resolves.toHaveLength(3);
  });
});
