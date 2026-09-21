import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantId, requireUser } from "./roles";
import { taskNotificationDrafts } from "../lib/taskNotifications";

/**
 * In-app notifications. Rows are inserted inside the same mutation that
 * changes a task, so the bell updates in realtime (Convex subscriptions).
 */

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(30);
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(100);
    return rows.filter((n) => n.readAt === undefined).length;
  },
});

export const markRead = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const n = await ctx.db.get(args.id);
    if (!n || n.userId !== user._id) throw new Error("Notification not found");
    if (n.readAt === undefined) await ctx.db.patch(args.id, { readAt: Date.now() });
  },
});

export const markAllRead = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(100);
    const now = Date.now();
    for (const n of rows) {
      if (n.readAt === undefined) await ctx.db.patch(n._id, { readAt: now });
    }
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
    await ctx.db.insert("notifications", {
      tenantId: task.tenantId,
      userId: d.userId as Id<"users">,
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
