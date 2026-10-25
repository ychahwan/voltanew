import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { isStaffRole, requireTenantId } from "./roles";
import { taskNotificationDrafts } from "../lib/taskNotifications";

/**
 * In-app notifications. Rows are inserted inside the same mutation that
 * changes a task, so the bell updates in realtime (Convex subscriptions).
 */

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || !isStaffRole(user.role)) return [];
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(30);
    return rows.filter((notification) => notification.tenantId === tenantId);
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || !isStaffRole(user.role)) return 0;
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_read_at", (q) =>
        q.eq("userId", user._id).eq("readAt", undefined),
      )
      .take(100);
    // The UI only displays exact values through nine, then a "9+" badge.
    // Returning a capped count keeps the subscription bounded while finding
    // old unread rows even when the latest notifications have been read.
    return rows.filter((notification) => notification.tenantId === tenantId).length;
  },
});

export const markRead = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || !isStaffRole(user.role)) {
      throw new Error("Notification not found");
    }
    const n = await ctx.db.get(args.id);
    if (
      !n ||
      n.userId !== user._id ||
      n.tenantId !== tenantId
    ) throw new Error("Notification not found");
    if (n.readAt === undefined) await ctx.db.patch(args.id, { readAt: Date.now() });
  },
});

export const markAllRead = mutation({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || !isStaffRole(user.role)) {
      return { isDone: true, continueCursor: "", marked: 0 };
    }
    const page = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 100)),
      });
    const now = Date.now();
    let marked = 0;
    for (const n of page.page) {
      if (n.tenantId !== tenantId) continue;
      if (n.readAt === undefined) await ctx.db.patch(n._id, { readAt: now });
      if (n.readAt === undefined) marked++;
    }
    return { isDone: page.isDone, continueCursor: page.continueCursor, marked };
  },
});

// ── Internal insertion used by task mutations ───────────────────────────────

type TaskDoc = Doc<"tasks">;

/**
 * Insert notification drafts for a task event. Must be called from within
 * the same mutation that performs the task change (same transaction).
 */
export async function notifyTaskEvent(
  ctx: MutationCtx,
  task: Pick<TaskDoc, "tenantId" | "_id" | "title" | "assigneeId" | "creatorId">,
  input: {
    action: "created" | "assigned" | "status";
    actorId: Id<"users">;
    actorName: string;
    newStatus?: string;
  },
): Promise<void> {
  const drafts = taskNotificationDrafts({
    action: input.action,
    taskId: task._id,
    taskTitle: task.title,
    actorId: input.actorId,
    actorName: input.actorName,
    assigneeId: task.assigneeId ?? null,
    creatorId: task.creatorId,
    newStatus: input.newStatus,
  });
  const now = Date.now();
  for (const d of drafts) {
    const userId = ctx.db.normalizeId("users", d.userId);
    if (!userId) continue;
    const recipient = await ctx.db.get(userId);
    // Task references can outlive a user's membership or contain corrupt
    // legacy IDs. Never disclose task details across tenant or role boundaries.
    if (!recipient || recipient.tenantId !== task.tenantId || !isStaffRole(recipient.role)) {
      continue;
    }
    await ctx.db.insert("notifications", {
      tenantId: task.tenantId,
      userId,
      type: d.type,
      title: d.title,
      body: d.body,
      link: d.link,
      createdAt: now,
    });
  }
}

/** Display name helper shared by task mutations. */
export function displayName(u: { name?: string; phone?: string } | null): string {
  return u?.name ?? u?.phone ?? "Someone";
}
