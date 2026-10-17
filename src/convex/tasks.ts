import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantId, requireRole, requireUser, assertTenantActive, isStaffRole } from "./roles";
import { ROLES } from "./schema";
import { notifyTaskEvent, displayName } from "./notifications";
import { createUploadIntent, consumeUploadIntent } from "./storageUploads";
import { deleteStorageIfUnreferenced } from "./storageReferences";

// ── Task templates ───────────────────────────────────────────────────────

/** Entity statuses that can trigger a template task. */
export const TEMPLATE_TRIGGERS = [
  "operational",
  "maintenance",
  "offline",
  "active",
  "suspended",
  "archived",
] as const;

export const templateDirectory = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId) return [];
    if (!isStaffRole(user.role)) return [];
    return await ctx.db
      .query("taskTemplates")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

function validateTemplateStatus(s: string) {
  if (!(TEMPLATE_TRIGGERS as readonly string[]).includes(s)) {
    throw new Error("Invalid trigger status");
  }
}

/** Admin-only template management. */
function requireTemplateManager(user: { role?: string }) {
  if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
    throw new Error("Forbidden: only tenant admins can manage task templates");
  }
}

/** Keep task assignments within the same staff roles offered by staffDirectory. */
async function requireAssignableAssignee(
  ctx: QueryCtx | MutationCtx,
  assigneeId: Id<"users">,
  tenantId: Id<"tenants">,
) {
  const assignee = await ctx.db.get(assigneeId);
  if (
    !assignee ||
    assignee.tenantId !== tenantId ||
    !isAssignableTaskRole(assignee.role)
  ) {
    throw new Error("Assignee not found in your tenant");
  }
  return assignee;
}

export const createTemplate = mutation({
  args: {
    name: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    priority: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("urgent"),
    ),
    triggerStatus: v.string(),
    defaultAssigneeId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireTemplateManager(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const name = args.name.trim();
    const title = requirePositiveTitle(args.title);
    if (!name) throw new Error("Template name is required");
    if (name.length > 80) throw new Error("Template name is too long (max 80 chars)");
    validateTemplateStatus(args.triggerStatus);
    if (args.defaultAssigneeId) {
      await requireAssignableAssignee(ctx, args.defaultAssigneeId, tenantId);
    }

    return await ctx.db.insert("taskTemplates", {
      tenantId,
      name,
      title,
      description: args.description?.trim() || undefined,
      priority: args.priority,
      triggerStatus: args.triggerStatus,
      defaultAssigneeId: args.defaultAssigneeId,
      createdAt: Date.now(),
    });
  },
});

export const updateTemplate = mutation({
  args: {
    id: v.id("taskTemplates"),
    name: v.optional(v.string()),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
    triggerStatus: v.optional(v.string()),
    defaultAssigneeId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireTemplateManager(user);
    const tpl = await ctx.db.get(args.id);
    if (!tpl) throw new Error("Template not found");
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId || tpl.tenantId !== tenantId) throw new Error("Template not found");

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Template name is required");
      if (name.length > 80) throw new Error("Template name is too long (max 80 chars)");
      patch.name = name;
    }
    if (args.title !== undefined) patch.title = requirePositiveTitle(args.title);
    if (args.description !== undefined) {
      patch.description = args.description.trim() || undefined;
    }
    if (args.priority !== undefined) {
      validatePriority(args.priority);
      patch.priority = args.priority;
    }
    if (args.triggerStatus !== undefined) {
      validateTemplateStatus(args.triggerStatus);
      patch.triggerStatus = args.triggerStatus;
    }
    if (args.defaultAssigneeId !== undefined) {
      if (args.defaultAssigneeId) {
        await requireAssignableAssignee(ctx, args.defaultAssigneeId, tenantId);
      }
      patch.defaultAssigneeId = args.defaultAssigneeId || undefined;
    }
    await ctx.db.patch(args.id, patch);
  },
});

export const removeTemplate = mutation({
  args: { id: v.id("taskTemplates") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    requireTemplateManager(user);
    const tpl = await ctx.db.get(args.id);
    if (!tpl) return;
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId || tpl.tenantId !== tenantId) throw new Error("Template not found");
    await ctx.db.delete(args.id);
  },
});

/**
 * Jira-lite tasks. Visibility is enforced server-side:
 * - tenant admin / platform admin: all tenant tasks
 * - assignee: their tasks
 * - creator: their tasks
 * - everyone else: nothing
 */

/**
 * Roles that can be assigned work: field operators, collectors and office
 * operators only. Tenant/platform admins manage work, they don't receive
 * it — assignment pickers and the server-side guard agree on this set.
 */
export function isAssignableTaskRole(
  role: string | undefined,
): role is "office_operator" | "field_operator" | "collector" {
  return (
    role === ROLES.OFFICE_OPERATOR ||
    role === ROLES.FIELD_OPERATOR ||
    role === ROLES.COLLECTOR
  );
}

/** Directory of assignable staff for the assignee picker (operators + collectors). */
export const staffDirectory = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId) return [];
    // Any staff member may read the directory to render assignment UIs,
    // but only staff roles get a result at all.
    if (!isStaffRole(user.role)) return [];
    // Assignable people = the tenant's office/field operators and
    // collectors. Platform admins belong to no workspace (tenantId null),
    // admins manage work rather than receive it, and customers receive
    // work, not do it — none appear in assignment pickers.
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    return users
      .filter((u) => isAssignableTaskRole(u.role))
      .map((u) => ({
        _id: u._id,
        name: u.name ?? u.phone ?? "Unnamed",
        phone: u.phone,
        role: u.role,
      }));
  },
});

/** Join task with assignee/creator display info (only for visible tasks). */
async function enrichTask(ctx: QueryCtx, task: Doc<"tasks">) {
  const assignee = task.assigneeId ? await ctx.db.get(task.assigneeId) : null;
  const creator = await ctx.db.get(task.creatorId);
  const imageUrl = task.imageStorageId ? await ctx.storage.getUrl(task.imageStorageId) : null;
  const completionPhotos = await ctx.db.query("taskCompletionPhotos")
    .withIndex("by_task", (q) => q.eq("taskId", task._id))
    .collect();
  const completionPhotoUrls = (await Promise.all(
    completionPhotos.map((photo) => ctx.storage.getUrl(photo.storageId)),
  )).filter((url): url is string => url !== null);
  return {
    ...task,
    assigneeName: assignee ? (assignee.name ?? assignee.phone ?? "Unnamed") : null,
    creatorName: creator ? (creator.name ?? creator.phone ?? "Unnamed") : "—",
    imageUrl,
    completionPhotoUrls,
  };
}

/**
 * Short-lived upload URL for a task image. Caller POSTs the file there and
 * passes the returned storageId to tasks.create. Same pattern as expenses.
 */
export const generateUploadUrl = mutation({
  args: { taskId: v.optional(v.id("tasks")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (args.taskId) {
      const { task } = await getVisibleTask(ctx, args.taskId);
      if (task.status === "done") throw new Error("Task is already done");
    } else if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN && user.role !== ROLES.OFFICE_OPERATOR) {
      throw new Error("Forbidden: only task managers can upload task images");
    }
    await assertTenantActive(ctx, user);
    if (!user.tenantId) throw new Error("No tenant assigned to this account");
    return await createUploadIntent(ctx, {
      tenantId: user.tenantId,
      userId: user._id,
      kind: "taskImage",
    });
  },
});

/** Storage URL for one task's image (visible-task check applies). */
export const imageUrl = query({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const { task } = await getVisibleTask(ctx, args.id);
    return task.imageStorageId ? await ctx.storage.getUrl(task.imageStorageId) : null;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId) return [];
    if (!isStaffRole(user.role)) return [];

    const isAdmin = user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    let rows;
    if (isAdmin) {
      rows = await ctx.db
        .query("tasks")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .collect();
    } else {
      // Assignee or creator only — union both indexed lookups.
      const mine = await ctx.db
        .query("tasks")
        .withIndex("by_assignee", (q) => q.eq("assigneeId", user._id))
        .collect();
      const created = await ctx.db
        .query("tasks")
        .withIndex("by_creator", (q) => q.eq("creatorId", user._id))
        .collect();
      const seen = new Set<string>();
      rows = [];
      for (const t of [...mine, ...created]) {
        if (t.tenantId !== tenantId) continue;
        if (seen.has(t._id)) continue;
        seen.add(t._id);
        rows.push(t);
      }
    }

    const out = [];
    for (const t of rows) out.push(await enrichTask(ctx, t));
    out.sort((a, b) => b.createdAt - a.createdAt);
    return out;
  },
});

const requirePositiveTitle = (title: string) => {
  const t = title.trim();
  if (!t) throw new Error("Title is required");
  if (t.length > 120) throw new Error("Title is too long (max 120 chars)");
  return t;
};

function validatePriority(p: string) {
  if (!["low", "medium", "high", "urgent"].includes(p)) {
    throw new Error("Invalid priority");
  }
}

function validateStatus(s: string) {
  if (!["todo", "in_progress", "done"].includes(s)) {
    throw new Error("Invalid status");
  }
}

export const create = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    priority: v.union(v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("urgent")),
    assigneeId: v.optional(v.id("users")),
    dueDate: v.optional(v.string()),
    /** Optional image (already uploaded to storage via generateUploadUrl). */
    imageStorageId: v.optional(v.string()),
    imageUploadIntentId: v.optional(v.id("uploadIntents")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN &&
      user.role !== ROLES.OFFICE_OPERATOR
    ) {
      throw new Error("Forbidden: only tenant admin or office operator can create tasks");
    }
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    return await insertTaskCore(ctx, {
      tenantId,
      creatorId: user._id,
      actor: user,
      title: args.title,
      description: args.description,
      priority: args.priority,
      assigneeId: args.assigneeId,
      dueDate: args.dueDate,
      imageStorageId: args.imageStorageId,
      imageUploadIntentId: args.imageUploadIntentId,
    });
  },
});

/** Shared task-insert + notify path (public create + template creation). */
async function insertTaskCore(
  ctx: MutationCtx,
  opts: {
    tenantId: Id<"tenants">;
    creatorId: Id<"users">;
    actor: { _id: Id<"users">; name?: string; phone?: string; role?: string };
    title: string;
    description?: string;
    priority: "low" | "medium" | "high" | "urgent";
    assigneeId?: Id<"users">;
    dueDate?: string;
    imageStorageId?: string;
    imageUploadIntentId?: Id<"uploadIntents">;
  },
): Promise<Id<"tasks">> {
  const title = requirePositiveTitle(opts.title);
  validatePriority(opts.priority);
  if (opts.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(opts.dueDate)) {
    throw new Error("Due date must be YYYY-MM-DD");
  }
  if (opts.assigneeId) {
    await requireAssignableAssignee(ctx, opts.assigneeId, opts.tenantId);
  }
  let imageStorageId: Id<"_storage"> | undefined;
  if (opts.imageStorageId !== undefined) {
    const normalizedStorageId = ctx.db.system.normalizeId("_storage", opts.imageStorageId);
    if (!normalizedStorageId) throw new Error("Invalid task image reference");
    imageStorageId = normalizedStorageId;
  }
  if (imageStorageId) {
    if (!opts.imageUploadIntentId) throw new Error("Upload authorization is required");
    await consumeUploadIntent(ctx, {
      intentId: opts.imageUploadIntentId,
      storageId: imageStorageId,
      tenantId: opts.tenantId,
      userId: opts.creatorId,
      kind: "taskImage",
    });
  } else if (opts.imageUploadIntentId) {
    throw new Error("Upload intent has no task image");
  }

  const taskId = await ctx.db.insert("tasks", {
    tenantId: opts.tenantId,
    title,
    description: opts.description?.trim() || undefined,
    status: "todo",
    priority: opts.priority,
    assigneeId: opts.assigneeId,
    creatorId: opts.creatorId,
    dueDate: opts.dueDate || undefined,
    imageStorageId,
    createdAt: Date.now(),
  });

  await notifyTaskEvent(
    ctx,
    {
      tenantId: opts.tenantId,
      _id: taskId,
      title,
      assigneeId: opts.assigneeId,
      creatorId: opts.creatorId,
    },
    {
      action: "created",
      actorId: opts.actor._id,
      actorName: displayName(opts.actor),
    },
  );
  return taskId;
}

/**
 * Create a task from a template (status-change flow). The caller may pick a
 * different assignee and tweak the title; everything else comes from the
 * template. Allowed for admins + office operators + field operators (field
 * operators change device statuses in the field and propose follow-up work).
 */
/**
 * Staff-facing blank task creation for the status-change prompt: mirrors
 * createFromTemplate's permission model (field operators may create the
 * follow-up task the prompt offers them) with a device/zone context.
 */
export const createFollowUp = mutation({
  args: {
    title: v.string(),
    description: v.optional(v.string()),
    priority: v.union(v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("urgent")),
    assigneeId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN &&
      user.role !== ROLES.OFFICE_OPERATOR &&
      user.role !== ROLES.FIELD_OPERATOR
    ) {
      throw new Error("Forbidden: staff only");
    }
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    return await insertTaskCore(ctx, {
      tenantId,
      creatorId: user._id,
      actor: user,
      title: requirePositiveTitle(args.title),
      description: args.description,
      priority: args.priority,
      assigneeId: args.assigneeId,
    });
  },
});

export const createFromTemplate = mutation({
  args: {
    templateId: v.id("taskTemplates"),
    assigneeId: v.optional(v.id("users")),
    titleSuffix: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN &&
      user.role !== ROLES.OFFICE_OPERATOR &&
      user.role !== ROLES.FIELD_OPERATOR
    ) {
      throw new Error("Forbidden: staff only");
    }
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const tpl = await ctx.db.get(args.templateId);
    if (!tpl || tpl.tenantId !== tenantId) throw new Error("Template not found");

    return await insertTaskCore(ctx, {
      tenantId,
      creatorId: user._id,
      actor: user,
      title: args.titleSuffix ? `${tpl.title} — ${args.titleSuffix}` : tpl.title,
      description: tpl.description,
      priority: tpl.priority,
      assigneeId: args.assigneeId ?? tpl.defaultAssigneeId,
    });
  },
});

/**
 * Server-side default assignee for the status→task prompt: the field
 * operator assigned to the entity's zone. Returns null when the entity has
 * no zone or no zone field operator.
 */
export const zoneFieldOperator = query({
  args: { tenantId: v.id("tenants"), zone: v.string() },
  handler: async (ctx, args) => {
    // SECURITY: staff only, and the requested tenant must be the caller's
    // own (platform admins may inspect any tenant). Without this, any
    // authenticated user could enumerate staff ids/names of OTHER tenants.
    const user = await requireUser(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    const { tenantId } = await requireTenantId(ctx, args.tenantId);
    if (!tenantId || tenantId !== args.tenantId) return null;
    const assignments = await ctx.db
      .query("zoneStaffAssignments")
      .withIndex("by_tenant_zone", (q) =>
        q.eq("tenantId", tenantId).eq("zone", args.zone),
      )
      .collect();
    for (const a of assignments) {
      if (a.kind !== "field") continue;
      const u = await ctx.db.get(a.userId);
      if (u && u.role === ROLES.FIELD_OPERATOR) {
        return { _id: u._id, name: u.name ?? u.phone ?? "Field Operator" };
      }
    }
    return null;
  },
});

/** Load a task and check the caller may see it. */
async function getVisibleTask(ctx: QueryCtx | MutationCtx, id: Id<"tasks">) {
  const user = await requireUser(ctx);
  if (!isStaffRole(user.role)) throw new Error("Forbidden: staff only");
  const { tenantId } = await requireTenantId(ctx);
  if (!tenantId) throw new Error("Task not found");
  const task = await ctx.db.get(id);
  if (!task) throw new Error("Task not found");
  if (!tenantId || task.tenantId !== tenantId) throw new Error("Task not found");
  const isAdmin = user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
  if (!isAdmin && task.assigneeId !== user._id && task.creatorId !== user._id) {
    throw new Error("Forbidden: you cannot access this task");
  }
  return { user, task };
}

export const updateStatus = mutation({
  args: {
    id: v.id("tasks"),
    status: v.union(v.literal("todo"), v.literal("in_progress"), v.literal("done")),
    completionImages: v.optional(v.array(v.object({
      storageId: v.string(),
      uploadIntentId: v.id("uploadIntents"),
    }))),
  },
  handler: async (ctx, args) => {
    const { user, task } = await getVisibleTask(ctx, args.id);
    validateStatus(args.status);
    // Assignee, creator, or admin may move a task (matches canEditTask.status)
    const mayMove =
      user.role === ROLES.TENANT_ADMIN ||
      user.role === ROLES.PLATFORM_ADMIN ||
      task.assigneeId === user._id ||
      task.creatorId === user._id;
    if (!mayMove) throw new Error("Forbidden: only the assignee, creator, or an admin can move this task");

    const images = args.completionImages ?? [];
    if (task.status === "done" && args.status === "done") {
      if (images.length === 0) return;
      const retryIds = images.map((image) => ctx.db.system.normalizeId("_storage", image.storageId));
      if (
        images.length > 5 ||
        retryIds.some((id) => !id) ||
        new Set(retryIds).size !== retryIds.length
      ) {
        throw new Error("Invalid or duplicate completion photo");
      }
      const existingPhotos = await ctx.db.query("taskCompletionPhotos")
        .withIndex("by_task", (q) => q.eq("taskId", task._id))
        .collect();
      const retryAlreadyStored = retryIds.every((storageId) =>
        storageId && existingPhotos.some((photo) => photo.storageId === storageId && photo.createdBy === user._id),
      );
      if (!retryAlreadyStored) throw new Error("Task is already done");
      return;
    }
    if (images.length > 0) {
      if (args.status !== "done") throw new Error("Completion photos require done status");
      if (images.length > 5) throw new Error("A task can have at most 5 completion photos");
      const existingCount = (await ctx.db.query("taskCompletionPhotos")
        .withIndex("by_task", (q) => q.eq("taskId", task._id))
        .take(6)).length;
      if (existingCount + images.length > 5) throw new Error("A task can have at most 5 completion photos");
      const ids = images.map((image) => ctx.db.system.normalizeId("_storage", image.storageId));
      if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
        throw new Error("Invalid or duplicate completion photo");
      }
      for (let index = 0; index < images.length; index += 1) {
        const storageId = ids[index];
        if (!storageId) throw new Error("Invalid completion photo");
        await consumeUploadIntent(ctx, {
          intentId: images[index].uploadIntentId,
          storageId,
          tenantId: task.tenantId,
          userId: user._id,
          kind: "taskImage",
        });
        await ctx.db.insert("taskCompletionPhotos", {
          tenantId: task.tenantId,
          taskId: task._id,
          storageId,
          createdBy: user._id,
          createdAt: Date.now(),
        });
      }
    }

    const patch: Record<string, unknown> = { status: args.status, updatedAt: Date.now() };
    if (args.status === "done") patch.completedAt = Date.now();
    if (args.status !== "done") patch.completedAt = undefined;
    await ctx.db.patch(args.id, patch);

    // Notify assignee + creator (excluding the actor) — same transaction
    await notifyTaskEvent(ctx, task, {
      action: "status",
      actorId: user._id,
      actorName: displayName(user),
      newStatus: args.status,
    });
  },
});

export const updateDetails = mutation({
  args: {
    id: v.id("tasks"),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    priority: v.optional(v.union(v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("urgent"))),
    assigneeId: v.optional(v.id("users")),
    /** Set true to unassign (v.id can't express an empty value). */
    clearAssignee: v.optional(v.boolean()),
    dueDate: v.optional(v.string()),
    /** Replace/attach an image (already uploaded via generateUploadUrl). */
    imageStorageId: v.optional(v.string()),
    imageUploadIntentId: v.optional(v.id("uploadIntents")),
    /** Explicit image removal (takes precedence over imageStorageId). */
    removeImage: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user, task } = await getVisibleTask(ctx, args.id);
    // Only creator or admins can edit details (matches canEditTask.details)
    const mayEdit =
      user.role === ROLES.TENANT_ADMIN ||
      user.role === ROLES.PLATFORM_ADMIN ||
      task.creatorId === user._id;
    if (!mayEdit) throw new Error("Forbidden: only the creator or an admin can edit this task");
    if (args.clearAssignee && args.assigneeId !== undefined) {
      throw new Error("Choose either to clear the assignee or assign a staff member");
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    const previousImageStorageId = task.imageStorageId;
    if (args.title !== undefined) patch.title = requirePositiveTitle(args.title);
    if (args.description !== undefined) patch.description = args.description.trim() || undefined;
    if (args.priority !== undefined) {
      validatePriority(args.priority);
      patch.priority = args.priority;
    }
    if (args.clearAssignee) {
      patch.assigneeId = undefined;
    } else if (args.assigneeId !== undefined) {
      if (args.assigneeId) {
        await requireAssignableAssignee(ctx, args.assigneeId, task.tenantId);
      }
      patch.assigneeId = args.assigneeId || undefined;
    }
    if (args.dueDate !== undefined) {
      if (args.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(args.dueDate)) {
        throw new Error("Due date must be YYYY-MM-DD");
      }
      patch.dueDate = args.dueDate || undefined;
    }
    // Image lifecycle: explicit removal wins; otherwise a new storage id
    // replaces the previous one. Old blobs are deleted only after the task
    // reference is changed and no other asset still uses the same object.
    if (args.removeImage) {
      patch.imageStorageId = undefined;
    } else if (args.imageStorageId !== undefined) {
      const nextImageStorageId = ctx.db.system.normalizeId("_storage", args.imageStorageId);
      if (!nextImageStorageId) throw new Error("Invalid task image reference");
      if (!args.imageUploadIntentId) throw new Error("Upload authorization is required");
      await consumeUploadIntent(ctx, {
        intentId: args.imageUploadIntentId,
        storageId: nextImageStorageId,
        tenantId: task.tenantId,
        userId: user._id,
        kind: "taskImage",
      });
      patch.imageStorageId = nextImageStorageId;
    } else if (args.imageUploadIntentId) {
      throw new Error("Upload intent has no task image");
    }
    await ctx.db.patch(args.id, patch);
    if (
      previousImageStorageId &&
      (args.removeImage || (args.imageStorageId && args.imageStorageId !== previousImageStorageId))
    ) {
      await deleteStorageIfUnreferenced(ctx, previousImageStorageId);
    }

    // Reassignment notification — same transaction
    if (args.assigneeId !== undefined) {
      const next = { ...task, assigneeId: (args.assigneeId || undefined) as Id<"users"> | undefined };
      if (next.assigneeId && next.assigneeId !== task.assigneeId) {
        await notifyTaskEvent(ctx, next, {
          action: "assigned",
          actorId: user._id,
          actorName: displayName(user),
        });
      }
    }
  },
});

async function deleteTaskCompletionPhotos(ctx: MutationCtx, taskId: Id<"tasks">) {
  const photos = await ctx.db.query("taskCompletionPhotos")
    .withIndex("by_task", (q) => q.eq("taskId", taskId))
    .collect();
  for (const photo of photos) {
    await ctx.db.delete(photo._id);
    await deleteStorageIfUnreferenced(ctx, photo.storageId);
  }
}

export const remove = mutation({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const { user, task } = await getVisibleTask(ctx, args.id);
    const mayManage =
      user.role === ROLES.TENANT_ADMIN ||
      user.role === ROLES.PLATFORM_ADMIN ||
      task.creatorId === user._id;
    if (!mayManage) throw new Error("Forbidden: only the creator or an admin can delete this task");
    await ctx.db.delete(args.id);
    await deleteTaskCompletionPhotos(ctx, args.id);
    if (task.imageStorageId) {
      await deleteStorageIfUnreferenced(ctx, task.imageStorageId);
    }
  },
});

const TASK_DELETE_BATCH_SIZE = 100;

/**
 * Delete one bounded batch of tenant tasks (admin only). Call again while
 * `hasMore` is true; each invocation is independently authorized and
 * transactional, so retries after interruption continue with remaining rows.
 * Task images are removed only after cross-table reference checks.
 */
export const removeAll = mutation({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
    if (!tenantId) throw new Error("No tenant assigned");
    const selected = await ctx.db
      .query("tasks")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(TASK_DELETE_BATCH_SIZE + 1);
    const hasMore = selected.length > TASK_DELETE_BATCH_SIZE;
    const tasks = selected.slice(0, TASK_DELETE_BATCH_SIZE);
    for (const task of tasks) {
      await ctx.db.delete(task._id);
      await deleteTaskCompletionPhotos(ctx, task._id);
      if (task.imageStorageId) {
        await deleteStorageIfUnreferenced(ctx, task.imageStorageId);
      }
    }
    return { removed: tasks.length, hasMore };
  },
});

// ── Demo seeding ─────────────────────────────────────────────────────────────

/** Seed a few sample tasks; idempotent (no-ops when the tenant has any). */
export async function seedTasksCore(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
): Promise<{ seeded: boolean }> {
  const existing = await ctx.db
    .query("tasks")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .first();
  if (existing) return { seeded: false };

  const staff = (await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect()) as { _id: Id<"users">; role?: string }[];
  const admin = staff.find((u) => u.role === ROLES.TENANT_ADMIN) ?? staff[0];
  if (!admin) return { seeded: false };
  const byRole = (r: string) => staff.find((u) => u.role === r);
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  const samples: {
    title: string;
    description: string;
    priority: "low" | "medium" | "high" | "urgent";
    assigneeId?: Id<"users">;
    dueDate?: string;
  }[] = [
    {
      title: "Read September meters for Main St cabinets",
      description: "Cabinets TV-A and EL-1 — record all kWh readings before billing.",
      priority: "high",
      assigneeId: byRole(ROLES.FIELD_OPERATOR)?._id,
      dueDate: day(3),
    },
    {
      title: "Collect overdue bills in zone 3",
      description: "Visit clients with overdue balances and record cash collections.",
      priority: "urgent",
      assigneeId: byRole(ROLES.COLLECTOR)?._id,
      dueDate: day(1),
    },
    {
      title: "Review client account codes",
      description: "Make sure every active client has a code and address on file.",
      priority: "medium",
      assigneeId: byRole(ROLES.OFFICE_OPERATOR)?._id,
    },
  ];

  for (const s of samples) {
    await ctx.db.insert("tasks", {
      tenantId,
      title: s.title,
      description: s.description,
      status: "todo",
      priority: s.priority,
      assigneeId: s.assigneeId,
      creatorId: admin._id,
      dueDate: s.dueDate,
      createdAt: Date.now(),
    });
  }
  return { seeded: true };
}

/** Internal wrapper for the bulk demo seeder (CLI actions can't touch db). */
export const seedTasksInternal = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    return await seedTasksCore(ctx, args.tenantId);
  },
});
