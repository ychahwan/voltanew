// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import type { FunctionReturnType } from "convex/server";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { notifyTaskEvent } from "../notifications";

type MarkAllReadPage = FunctionReturnType<typeof api.notifications.markAllRead>;

describe("notification read state", () => {
  it("does not notify stale cross-tenant or customer task recipients", async () => {
    const t = convexTest(schema, modules);
    const { notifications } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const actorId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      const assigneeId = await ctx.db.insert("users", { role: "field_operator", tenantId });
      const foreignCreatorId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: otherTenantId });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      const taskId = await ctx.db.insert("tasks", {
        tenantId,
        creatorId: foreignCreatorId,
        assigneeId,
        title: "Inspect private cabinet",
        status: "todo",
        priority: "high",
        createdAt: 1,
      });
      await notifyTaskEvent(ctx, {
        _id: taskId,
        tenantId,
        title: "Inspect private cabinet",
        creatorId: foreignCreatorId,
        assigneeId: customerId,
      }, {
        action: "status",
        actorId,
        actorName: "Operator",
        newStatus: "done",
      });
      return { notifications: await ctx.db.query("notifications").collect() };
    });

    expect(notifications).toEqual([]);
  });

  it("finds old unread records and marks every user notification across bounded pages", async () => {
    const t = convexTest(schema, modules);
    const { userId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const otherUserId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: otherTenantId });
      for (let index = 0; index < 235; index += 1) {
        await ctx.db.insert("notifications", {
          tenantId,
          userId,
          type: "task.status",
          title: `Task ${index}`,
          body: "Updated",
          link: "/app/tasks",
          ...(index < 120 ? { readAt: index + 1 } : {}),
          createdAt: index + 1,
        });
      }
      await ctx.db.insert("notifications", {
        tenantId: otherTenantId,
        userId: otherUserId,
        type: "task.status",
        title: "Other tenant task",
        body: "Updated",
        link: "/app/tasks",
        createdAt: 1,
      });
      return { userId };
    });

    const authed = t.withIdentity({ subject: userId });
    await expect(authed.query(api.notifications.unreadCount, {})).resolves.toBe(100);

    let cursor: string | null = null;
    let isDone = false;
    let marked = 0;
    let pages = 0;
    while (!isDone) {
      const page: MarkAllReadPage = await authed.mutation(api.notifications.markAllRead, {
        paginationOpts: { numItems: 100, cursor },
      });
      cursor = page.continueCursor;
      isDone = page.isDone;
      marked += page.marked;
      pages += 1;
    }

    expect(pages).toBe(3);
    expect(marked).toBe(115);
    await expect(authed.query(api.notifications.unreadCount, {})).resolves.toBe(0);
  });

  it("does not let a user mark another user's notification as read", async () => {
    const t = convexTest(schema, modules);
    const { userId, foreignNotificationId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const foreignUserId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: otherTenantId });
      const foreignNotificationId = await ctx.db.insert("notifications", {
        tenantId: otherTenantId,
        userId: foreignUserId,
        type: "task.status",
        title: "Private task",
        body: "Updated",
        link: "/app/tasks",
        createdAt: 1,
      });
      return { userId, foreignNotificationId };
    });

    await expect(t.withIdentity({ subject: userId }).mutation(api.notifications.markRead, {
      id: foreignNotificationId,
    })).rejects.toThrow(/Notification not found/);
    const foreignNotification = await t.run(async (ctx) => ctx.db.get(foreignNotificationId));
    expect(foreignNotification).not.toHaveProperty("readAt");
  });

  it("filters recipient rows by active tenant in reads and acknowledgements", async () => {
    const t = convexTest(schema, modules);
    const { userId, localNotificationId, mismatchedNotificationId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const localNotificationId = await ctx.db.insert("notifications", {
        tenantId,
        userId,
        type: "task.status",
        title: "Local task",
        body: "Updated",
        link: "/app/tasks",
        createdAt: 1,
      });
      const mismatchedNotificationId = await ctx.db.insert("notifications", {
        tenantId: otherTenantId,
        userId,
        type: "task.status",
        title: "Foreign tenant task",
        body: "Updated",
        link: "/app/tasks",
        createdAt: 2,
      });
      return { userId, localNotificationId, mismatchedNotificationId };
    });
    const authed = t.withIdentity({ subject: userId });

    await expect(authed.query(api.notifications.list, {})).resolves.toEqual([
      expect.objectContaining({ _id: localNotificationId }),
    ]);
    await expect(authed.query(api.notifications.unreadCount, {})).resolves.toBe(1);
    await expect(authed.mutation(api.notifications.markRead, {
      id: mismatchedNotificationId,
    })).rejects.toThrow(/Notification not found/);

    const page = await authed.mutation(api.notifications.markAllRead, {
      paginationOpts: { numItems: 100, cursor: null },
    });
    expect(page.marked).toBe(1);
    const mismatched = await t.run(async (ctx) => ctx.db.get(mismatchedNotificationId));
    expect(mismatched).not.toHaveProperty("readAt");
  });

  it("does not expose task notifications to customer-role accounts", async () => {
    const t = convexTest(schema, modules);
    const { customerId, notificationId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      const notificationId = await ctx.db.insert("notifications", {
        tenantId,
        userId: customerId,
        type: "task.status",
        title: "Staff task",
        body: "Updated",
        link: "/app/tasks",
        createdAt: 1,
      });
      return { customerId, notificationId };
    });
    const customer = t.withIdentity({ subject: customerId });

    await expect(customer.query(api.notifications.list, {})).resolves.toEqual([]);
    await expect(customer.query(api.notifications.unreadCount, {})).resolves.toBe(0);
    await expect(customer.mutation(api.notifications.markRead, { id: notificationId }))
      .rejects.toThrow(/Notification not found/);
    await expect(customer.mutation(api.notifications.markAllRead, {
      paginationOpts: { numItems: 100, cursor: null },
    })).resolves.toMatchObject({ marked: 0 });
  });
});
