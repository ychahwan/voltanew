import { v } from "convex/values";
import {
  paginationOptsValidator,
  type Expression,
  type Query,
} from "convex/server";
import { query, mutation, internalMutation } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { DataModel } from "./_generated/dataModel";
import {
  requireTenantId,
  requireRole,
  requireUser,
  assertTenantActive,
  isStaffRole,
} from "./roles";
import { ROLES } from "./schema";
import { notifyTaskEvent, displayName } from "./notifications";
import {
  createUploadIntent,
  consumeUploadIntent,
  getVerifiedStorageUrl,
} from "./storageUploads";
import { deleteStorageIfUnreferenced } from "./storageReferences";
import { LIMITS } from "../lib/limits";

const MAX_LEGACY_TASK_LIST_ROWS = 100;
const MAX_TASK_TEMPLATES = 500;
const MAX_ASSIGNABLE_STAFF = 500;
const MAX_ZONE_ASSIGNMENTS_FOR_DEFAULT = 500;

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
    const templates = await ctx.db
      .query("taskTemplates")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_TASK_TEMPLATES + 1);
    if (templates.length > MAX_TASK_TEMPLATES) {
      throw new Error("Task template directory exceeds its safe read limit");
    }
    return templates;
  },
});

function validateTemplateStatus(s: string) {
  if (!(TEMPLATE_TRIGGERS as readonly string[]).includes(s)) {
    throw new Error("Invalid trigger status");
  }
}

function normalizeTaskDescription(
  value: string | undefined,
): string | undefined {
  if (value === undefined) return undefined;
  if (value.length > LIMITS.description) {
    throw new Error(
      `Description must be ${LIMITS.description} characters or fewer`,
    );
  }
  return value.trim() || undefined;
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
    if (name.length > 80)
      throw new Error("Template name is too long (max 80 chars)");
    validateTemplateStatus(args.triggerStatus);
    if (args.defaultAssigneeId) {
      await requireAssignableAssignee(ctx, args.defaultAssigneeId, tenantId);
    }

    return await ctx.db.insert("taskTemplates", {
      tenantId,
      name,
      title,
      description: normalizeTaskDescription(args.description),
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
    if (!tenantId || tpl.tenantId !== tenantId)
      throw new Error("Template not found");

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Template name is required");
      if (name.length > 80)
        throw new Error("Template name is too long (max 80 chars)");
      patch.name = name;
    }
    if (args.title !== undefined)
      patch.title = requirePositiveTitle(args.title);
    if (args.description !== undefined) {
      patch.description = normalizeTaskDescription(args.description);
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
    if (!tenantId || tpl.tenantId !== tenantId)
      throw new Error("Template not found");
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

type TaskFeedFilters = {
  status?: Doc<"tasks">["status"];
  priority?: Doc<"tasks">["priority"];
  dueDate?: string;
  assigneeId?: Id<"users">;
  unassigned?: boolean;
};

function taskFeedQuery(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  kind: "tenant" | "assigned" | "created",
  actorId: Id<"users">,
  filters: TaskFeedFilters,
): Query<DataModel["tasks"]> {
  const tasks = ctx.db.query("tasks");
  const { status, priority, dueDate, assigneeId, unassigned } = filters;
  if (kind === "tenant") {
    if (dueDate) {
      return tasks.withIndex("by_tenant_due_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("dueDate", dueDate),
      );
    }
    if (assigneeId) {
      return tasks.withIndex("by_tenant_assignee_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("assigneeId", assigneeId),
      );
    }
    if (unassigned) {
      return tasks.withIndex("by_tenant_assignee_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("assigneeId", undefined),
      );
    }
    if (status) {
      return tasks.withIndex("by_tenant_status_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("status", status),
      );
    }
    if (priority) {
      return tasks.withIndex("by_tenant_priority_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("priority", priority),
      );
    }
    return tasks.withIndex("by_tenant_createdAt", (q) =>
      q.eq("tenantId", tenantId),
    );
  }

  const isAssignedFeed = kind === "assigned";
  if (dueDate) {
    return isAssignedFeed
      ? tasks.withIndex("by_tenant_assignee_due_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("assigneeId", actorId)
            .eq("dueDate", dueDate),
        )
      : tasks.withIndex("by_tenant_creator_due_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("creatorId", actorId)
            .eq("dueDate", dueDate),
        );
  }
  if (status) {
    return isAssignedFeed
      ? tasks.withIndex("by_tenant_assignee_status_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("assigneeId", actorId)
            .eq("status", status),
        )
      : tasks.withIndex("by_tenant_creator_status_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("creatorId", actorId)
            .eq("status", status),
        );
  }
  if (priority) {
    return isAssignedFeed
      ? tasks.withIndex("by_tenant_assignee_priority_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("assigneeId", actorId)
            .eq("priority", priority),
        )
      : tasks.withIndex("by_tenant_creator_priority_createdAt", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("creatorId", actorId)
            .eq("priority", priority),
        );
  }
  return isAssignedFeed
    ? tasks.withIndex("by_tenant_assignee_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("assigneeId", actorId),
      )
    : tasks.withIndex("by_tenant_creator_createdAt", (q) =>
        q.eq("tenantId", tenantId).eq("creatorId", actorId),
      );
}

function applyTaskFeedFilters(
  query: Query<DataModel["tasks"]>,
  filters: TaskFeedFilters,
): Query<DataModel["tasks"]> {
  if (
    !filters.status &&
    !filters.priority &&
    !filters.dueDate &&
    !filters.assigneeId &&
    !filters.unassigned
  ) {
    return query;
  }
  return query.filter((q) => {
    const conditions: Expression<boolean>[] = [];
    if (filters.status) conditions.push(q.eq(q.field("status"), filters.status));
    if (filters.priority) conditions.push(q.eq(q.field("priority"), filters.priority));
    if (filters.dueDate) conditions.push(q.eq(q.field("dueDate"), filters.dueDate));
    if (filters.assigneeId) conditions.push(q.eq(q.field("assigneeId"), filters.assigneeId));
    if (filters.unassigned) conditions.push(q.eq(q.field("assigneeId"), undefined));
    return conditions.length === 0 ? true : q.and(...conditions);
  });
}

function validateTaskFeedFilters(filters: TaskFeedFilters) {
  if (filters.assigneeId && filters.unassigned) {
    throw new Error("Choose one task assignee filter");
  }
  if (filters.dueDate) requireTaskDate(filters.dueDate);
}

function matchesTaskFeedFilters(task: Doc<"tasks">, filters: TaskFeedFilters) {
  return (
    (!filters.status || task.status === filters.status) &&
    (!filters.priority || task.priority === filters.priority) &&
    (!filters.dueDate || task.dueDate === filters.dueDate) &&
    (!filters.assigneeId || task.assigneeId === filters.assigneeId) &&
    (!filters.unassigned || task.assigneeId === undefined)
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
    // A tenant may have a very large customer directory. Never collect the
    // whole users table to build a comparatively small staff picker: query
    // only the three assignable roles through the compound tenant/role index.
    // Refuse an oversized roster rather than silently presenting an incomplete
    // list; a searchable/paginated staff picker is the follow-up if a tenant
    // genuinely has more than this operational bound.
    const roles = [
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.COLLECTOR,
    ] as const;
    const byRole = await Promise.all(
      roles.map((role) =>
        ctx.db
          .query("users")
          .withIndex("by_tenant_role", (q) =>
            q.eq("tenantId", tenantId).eq("role", role),
          )
          .take(MAX_ASSIGNABLE_STAFF + 1),
      ),
    );
    if (byRole.some((users) => users.length > MAX_ASSIGNABLE_STAFF)) {
      throw new Error(
        "This workspace exceeds the current assignable-staff picker limit; paginated staff search is required.",
      );
    }
    return byRole.flat().map((u) => ({
      _id: u._id,
      name: u.name ?? u.phone ?? "Unnamed",
      phone: u.phone,
      role: u.role,
    }));
  },
});

/** Join task with assignee/creator display info (only for visible tasks). */
async function enrichTask(ctx: QueryCtx, task: Doc<"tasks">) {
  const [candidateAssignee, candidateCreator] = await Promise.all([
    task.assigneeId ? ctx.db.get(task.assigneeId) : null,
    ctx.db.get(task.creatorId),
  ]);
  // Legacy/inconsistent task references must not expose another tenant's
  // account names even when the task row itself is correctly tenant-scoped.
  const assignee =
    candidateAssignee?.tenantId === task.tenantId ? candidateAssignee : null;
  const creator =
    candidateCreator?.tenantId === task.tenantId ? candidateCreator : null;
  const imageUrl = task.imageStorageId
    ? await getVerifiedStorageUrl(ctx, {
        storageId: task.imageStorageId,
        tenantId: task.tenantId,
        kind: "taskImage",
      })
    : null;
  const completionPhotos = await ctx.db
    .query("taskCompletionPhotos")
    .withIndex("by_task", (q) => q.eq("taskId", task._id))
    .take(6);
  const completionPhotoUrls = (
    await Promise.all(
      completionPhotos
        .filter((photo) => photo.tenantId === task.tenantId)
        .slice(0, 5)
        .map((photo) =>
          getVerifiedStorageUrl(ctx, {
            storageId: photo.storageId,
            tenantId: task.tenantId,
            kind: "taskImage",
          }),
        ),
    )
  ).filter((url): url is string => url !== null);
  return {
    ...task,
    assigneeName: assignee
      ? (assignee.name ?? assignee.phone ?? "Unnamed")
      : null,
    creatorName: creator ? (creator.name ?? creator.phone ?? "Unnamed") : "—",
    imageUrl,
    completionPhotoUrls,
  };
}

/**
 * Short-lived upload intent for a task image. The authenticated storage
 * endpoint binds the resulting ID before it can be attached.
 */
export const generateUploadUrl = mutation({
  args: { taskId: v.optional(v.id("tasks")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (args.taskId) {
      const { task } = await getVisibleTask(ctx, args.taskId);
      if (task.status === "done") throw new Error("Task is already done");
    } else if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN &&
      user.role !== ROLES.OFFICE_OPERATOR
    ) {
      throw new Error("Forbidden: only task managers can upload task images");
    }
    await assertTenantActive(ctx, user);
    if (!user.tenantId) throw new Error("No tenant assigned to this account");
    return await createUploadIntent(ctx, {
      tenantId: user.tenantId,
      userId: user._id,
      kind: "taskImage",
      taskId: args.taskId,
    });
  },
});

/** Storage URL for one task's image (visible-task check applies). */
export const imageUrl = query({
  args: { id: v.id("tasks") },
  handler: async (ctx, args) => {
    const { task } = await getVisibleTask(ctx, args.id);
    return task.imageStorageId
      ? await getVerifiedStorageUrl(ctx, {
          storageId: task.imageStorageId,
          tenantId: task.tenantId,
          kind: "taskImage",
        })
      : null;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId) return [];
    if (!isStaffRole(user.role)) return [];

    const isAdmin =
      user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    let rows;
    if (isAdmin) {
      rows = await ctx.db
        .query("tasks")
        .withIndex("by_tenant_createdAt", (q) => q.eq("tenantId", tenantId))
        .order("desc")
        .take(MAX_LEGACY_TASK_LIST_ROWS + 1);
      if (rows.length > MAX_LEGACY_TASK_LIST_ROWS) {
        throw new Error(
          "Task history exceeds the legacy response limit; use paginated task feeds",
        );
      }
    } else {
      // Preserve visibility while constraining every source query to tenant +
      // caller. Preflight each source before any enrichment joins.
      const [mine, created] = await Promise.all([
        ctx.db
          .query("tasks")
          .withIndex("by_tenant_assignee_createdAt", (q) =>
            q.eq("tenantId", tenantId).eq("assigneeId", user._id),
          )
          .order("desc")
          .take(MAX_LEGACY_TASK_LIST_ROWS + 1),
        ctx.db
          .query("tasks")
          .withIndex("by_tenant_creator_createdAt", (q) =>
            q.eq("tenantId", tenantId).eq("creatorId", user._id),
          )
          .order("desc")
          .take(MAX_LEGACY_TASK_LIST_ROWS + 1),
      ]);
      if (
        mine.length > MAX_LEGACY_TASK_LIST_ROWS ||
        created.length > MAX_LEGACY_TASK_LIST_ROWS
      ) {
        throw new Error(
          "Task history exceeds the legacy response limit; use paginated task feeds",
        );
      }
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

/**
 * Bounded web task feed. Admins page the tenant feed; other staff page only
 * their created or assigned tasks. This is the preferred contract for web and
 * mobile; the legacy one-shot list is retained with a strict compatibility cap.
 */
export const listPage = query({
  args: {
    kind: v.union(
      v.literal("tenant"),
      v.literal("assigned"),
      v.literal("created"),
    ),
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal("todo"),
        v.literal("in_progress"),
        v.literal("done"),
      ),
    ),
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
    dueDate: v.optional(v.string()),
    assigneeId: v.optional(v.id("users")),
    unassigned: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    const empty = { page: [], isDone: true, continueCursor: "" };
    if (!tenantId || user.role === ROLES.CUSTOMER) return empty;

    const isAdmin =
      user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    if (isAdmin !== (args.kind === "tenant")) {
      throw new Error("Forbidden: task feed does not match this account role");
    }
    const paginationOpts = {
      ...args.paginationOpts,
      numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 100),
      ...(args.search?.trim() || args.status || args.priority || args.dueDate || args.assigneeId || args.unassigned
        ? { maximumRowsRead: Math.min(args.paginationOpts.maximumRowsRead ?? 2_000, 2_000) }
        : {}),
    };
    const filters: TaskFeedFilters = {
      status: args.status,
      priority: args.priority,
      dueDate: args.dueDate,
      assigneeId: args.assigneeId,
      unassigned: args.unassigned,
    };
    validateTaskFeedFilters(filters);
    if (
      args.kind === "assigned" &&
      (filters.unassigned ||
        (filters.assigneeId && filters.assigneeId !== user._id))
    ) {
      return empty;
    }
    const needle = args.search?.trim();
    let result;
    if (needle && needle.length >= 2) {
      const indexed = ctx.db
        .query("tasks")
        .withSearchIndex("search_title", (q) => {
          let scoped = q.search("title", needle).eq("tenantId", tenantId);
          if (args.kind === "assigned") scoped = scoped.eq("assigneeId", user._id);
          if (args.kind === "created") scoped = scoped.eq("creatorId", user._id);
          if (filters.status) scoped = scoped.eq("status", filters.status);
          if (filters.priority) scoped = scoped.eq("priority", filters.priority);
          if (filters.dueDate) scoped = scoped.eq("dueDate", filters.dueDate);
          if (filters.assigneeId && args.kind !== "assigned") {
            scoped = scoped.eq("assigneeId", filters.assigneeId);
          }
          if (filters.unassigned) scoped = scoped.eq("assigneeId", undefined);
          return scoped;
        });
      result = await indexed.paginate(paginationOpts);
    } else {
      result = await applyTaskFeedFilters(
        taskFeedQuery(ctx, tenantId, args.kind, user._id, filters),
        filters,
      )
        .order("desc")
        .paginate(paginationOpts);
    }
    return {
      ...result,
      page: await Promise.all(result.page.map((task) => enrichTask(ctx, task))),
    };
  },
});

/** Exact visible task total while results fit a bounded tenant/user-indexed read. */
export const directoryCount = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("todo"),
        v.literal("in_progress"),
        v.literal("done"),
      ),
    ),
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
    dueDate: v.optional(v.string()),
    assigneeId: v.optional(v.id("users")),
    unassigned: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER || !isStaffRole(user.role))
      return null;
    const limit = 5_000;
    const filters: TaskFeedFilters = {
      status: args.status,
      priority: args.priority,
      dueDate: args.dueDate,
      assigneeId: args.assigneeId,
      unassigned: args.unassigned,
    };
    validateTaskFeedFilters(filters);
    const isAdmin =
      user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    const readFilteredRows = async (
      kind: "tenant" | "assigned" | "created",
    ): Promise<Doc<"tasks">[] | null> => {
      if (
        kind === "assigned" &&
        (filters.unassigned ||
          (filters.assigneeId && filters.assigneeId !== user._id))
      ) {
        return [];
      }
      const rows = await taskFeedQuery(ctx, tenantId, kind, user._id, filters)
        .order("desc")
        .take(limit + 1);
      return rows.length <= limit ? rows : null;
    };
    if (isAdmin) {
      const tasks = await readFilteredRows("tenant");
      return tasks
        ? {
            totalRecordCount: tasks.filter((task) =>
              matchesTaskFeedFilters(task, filters),
            ).length,
          }
        : null;
    }

    const [assigned, created] = await Promise.all([
      readFilteredRows("assigned"),
      readFilteredRows("created"),
    ]);
    if (!assigned || !created) return null;
    const totalRecordCount = new Set(
      [...assigned, ...created]
        .filter((task) => matchesTaskFeedFilters(task, filters))
        .map((task) => task._id),
    ).size;
    return totalRecordCount <= limit ? { totalRecordCount } : null;
  },
});

/** Compact, bounded mobile dashboard data; never returns/enriches the full task ledger. */
export const dashboardSummary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    const unavailable = {
      available: false,
      openCount: 0,
      overdueCount: 0,
      byAssignee: [],
    };
    if (!tenantId || !isStaffRole(user.role)) {
      return { available: true, openCount: 0, overdueCount: 0, byAssignee: [] };
    }

    const limit = 1_001;
    const statuses = ["todo", "in_progress"] as const;
    const isAdmin =
      user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    const rows: Doc<"tasks">[] = [];

    for (const status of statuses) {
      if (isAdmin) {
        const bucket = await ctx.db
          .query("tasks")
          .withIndex("by_tenant_status", (q) =>
            q.eq("tenantId", tenantId).eq("status", status),
          )
          .take(limit);
        if (bucket.length === limit) return unavailable;
        rows.push(...bucket);
      } else {
        const [assigned, created] = await Promise.all([
          ctx.db
            .query("tasks")
            .withIndex("by_tenant_assignee_status", (q) =>
              q
                .eq("tenantId", tenantId)
                .eq("assigneeId", user._id)
                .eq("status", status),
            )
            .take(limit),
          ctx.db
            .query("tasks")
            .withIndex("by_tenant_creator_status", (q) =>
              q
                .eq("tenantId", tenantId)
                .eq("creatorId", user._id)
                .eq("status", status),
            )
            .take(limit),
        ]);
        if (assigned.length === limit || created.length === limit)
          return unavailable;
        rows.push(...assigned, ...created);
      }
    }

    const uniqueRows = [
      ...new Map(rows.map((task) => [task._id, task])).values(),
    ];
    if (uniqueRows.length > 1_000) return unavailable;
    const today = new Date().toISOString().slice(0, 10);
    const assigneeCounts = new Map<
      string,
      { name: string; open: number; todo: number; inProg: number }
    >();
    let overdueCount = 0;
    for (const task of uniqueRows) {
      if (task.dueDate && task.dueDate < today) overdueCount += 1;
      const key = task.assigneeId ?? "unassigned";
      const entry = assigneeCounts.get(key) ?? {
        name: task.assigneeId ? "Unavailable assignee" : "Unassigned",
        open: 0,
        todo: 0,
        inProg: 0,
      };
      entry.open += 1;
      if (task.status === "in_progress") entry.inProg += 1;
      else entry.todo += 1;
      assigneeCounts.set(key, entry);
    }
    const assignedIds = uniqueRows.reduce<Id<"users">[]>((ids, task) => {
      if (task.assigneeId && !ids.includes(task.assigneeId))
        ids.push(task.assigneeId);
      return ids;
    }, []);
    const assignees = await Promise.all(
      assignedIds.map((id) => ctx.db.get(id)),
    );
    const assigneeNames = new Map<string, string>(
      assignedIds.map((id, index) => {
        const assignee = assignees[index];
        return [
          id,
          assignee?.tenantId === tenantId
            ? displayName(assignee)
            : "Unavailable assignee",
        ] as const;
      }),
    );
    const byAssignee = [...assigneeCounts.entries()]
      .map(([id, entry]) => ({
        ...entry,
        name:
          id === "unassigned"
            ? entry.name
            : (assigneeNames.get(id) ?? "Unavailable assignee"),
      }))
      .sort((left, right) => right.open - left.open)
      .slice(0, 6);

    return {
      available: true,
      openCount: uniqueRows.length,
      overdueCount,
      byAssignee,
    };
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
    priority: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("urgent"),
    ),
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
      throw new Error(
        "Forbidden: only tenant admin or office operator can create tasks",
      );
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
  if (opts.dueDate) requireTaskDate(opts.dueDate);
  if (opts.assigneeId) {
    await requireAssignableAssignee(ctx, opts.assigneeId, opts.tenantId);
  }
  let imageStorageId: Id<"_storage"> | undefined;
  if (opts.imageStorageId !== undefined) {
    const normalizedStorageId = ctx.db.system.normalizeId(
      "_storage",
      opts.imageStorageId,
    );
    if (!normalizedStorageId) throw new Error("Invalid task image reference");
    imageStorageId = normalizedStorageId;
  }
  if (imageStorageId) {
    if (!opts.imageUploadIntentId)
      throw new Error("Upload authorization is required");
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
    description: normalizeTaskDescription(opts.description),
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
    priority: v.union(
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
      v.literal("urgent"),
    ),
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
    if (!tpl || tpl.tenantId !== tenantId)
      throw new Error("Template not found");

    return await insertTaskCore(ctx, {
      tenantId,
      creatorId: user._id,
      actor: user,
      title: args.titleSuffix
        ? `${tpl.title} — ${args.titleSuffix}`
        : tpl.title,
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
      .take(MAX_ZONE_ASSIGNMENTS_FOR_DEFAULT + 1);
    if (assignments.length > MAX_ZONE_ASSIGNMENTS_FOR_DEFAULT) {
      throw new Error(
        "This zone exceeds the default-assignee lookup limit; use the staffing directory to choose an assignee.",
      );
    }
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
  if (!tenantId || task.tenantId !== tenantId)
    throw new Error("Task not found");
  const isAdmin =
    user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
  if (!isAdmin && task.assigneeId !== user._id && task.creatorId !== user._id) {
    throw new Error("Forbidden: you cannot access this task");
  }
  return { user, task };
}

export const updateStatus = mutation({
  args: {
    id: v.id("tasks"),
    status: v.union(
      v.literal("todo"),
      v.literal("in_progress"),
      v.literal("done"),
    ),
    completionImages: v.optional(
      v.array(
        v.object({
          storageId: v.string(),
          uploadIntentId: v.id("uploadIntents"),
        }),
      ),
    ),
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
    if (!mayMove)
      throw new Error(
        "Forbidden: only the assignee, creator, or an admin can move this task",
      );

    const images = args.completionImages ?? [];
    if (task.status === "done" && args.status === "done") {
      if (images.length === 0) return;
      const retryIds = images.map((image) =>
        ctx.db.system.normalizeId("_storage", image.storageId),
      );
      if (
        images.length > 5 ||
        retryIds.some((id) => !id) ||
        new Set(retryIds).size !== retryIds.length
      ) {
        throw new Error("Invalid or duplicate completion photo");
      }
      const existingPhotos = await ctx.db
        .query("taskCompletionPhotos")
        .withIndex("by_task", (q) => q.eq("taskId", task._id))
        .take(6);
      if (existingPhotos.length > 5) {
        throw new Error(
          "Task has more than 5 completion photos; review the task before retrying",
        );
      }
      if (existingPhotos.some((photo) => photo.tenantId !== task.tenantId)) {
        throw new Error("Task completion photo belongs to another tenant");
      }
      const retryAlreadyStored = retryIds.every(
        (storageId) =>
          storageId &&
          existingPhotos.some(
            (photo) =>
              photo.storageId === storageId && photo.createdBy === user._id,
          ),
      );
      if (!retryAlreadyStored) throw new Error("Task is already done");
      return;
    }
    if (images.length > 0) {
      if (args.status !== "done")
        throw new Error("Completion photos require done status");
      if (images.length > 5)
        throw new Error("A task can have at most 5 completion photos");
      const existingCount = (
        await ctx.db
          .query("taskCompletionPhotos")
          .withIndex("by_task", (q) => q.eq("taskId", task._id))
          .take(6)
      ).length;
      if (existingCount + images.length > 5)
        throw new Error("A task can have at most 5 completion photos");
      const ids = images.map((image) =>
        ctx.db.system.normalizeId("_storage", image.storageId),
      );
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
          taskId: task._id,
          requireTaskBinding: true,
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

    const patch: Record<string, unknown> = {
      status: args.status,
      updatedAt: Date.now(),
    };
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
    priority: v.optional(
      v.union(
        v.literal("low"),
        v.literal("medium"),
        v.literal("high"),
        v.literal("urgent"),
      ),
    ),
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
    if (!mayEdit)
      throw new Error(
        "Forbidden: only the creator or an admin can edit this task",
      );
    if (args.clearAssignee && args.assigneeId !== undefined) {
      throw new Error(
        "Choose either to clear the assignee or assign a staff member",
      );
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() };
    const previousImageStorageId = task.imageStorageId;
    if (args.title !== undefined)
      patch.title = requirePositiveTitle(args.title);
    if (args.description !== undefined) {
      patch.description = normalizeTaskDescription(args.description);
    }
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
      if (args.dueDate) requireTaskDate(args.dueDate);
      patch.dueDate = args.dueDate || undefined;
    }
    // Image lifecycle: explicit removal wins; otherwise a new storage id
    // replaces the previous one. Old blobs are deleted only after the task
    // reference is changed and no other asset still uses the same object.
    if (args.removeImage) {
      patch.imageStorageId = undefined;
    } else if (args.imageStorageId !== undefined) {
      const nextImageStorageId = ctx.db.system.normalizeId(
        "_storage",
        args.imageStorageId,
      );
      if (!nextImageStorageId) throw new Error("Invalid task image reference");
      if (!args.imageUploadIntentId)
        throw new Error("Upload authorization is required");
      await consumeUploadIntent(ctx, {
        intentId: args.imageUploadIntentId,
        storageId: nextImageStorageId,
        tenantId: task.tenantId,
        userId: user._id,
        kind: "taskImage",
        taskId: task._id,
      });
      patch.imageStorageId = nextImageStorageId;
    } else if (args.imageUploadIntentId) {
      throw new Error("Upload intent has no task image");
    }
    await ctx.db.patch(args.id, patch);
    if (
      previousImageStorageId &&
      (args.removeImage ||
        (args.imageStorageId && args.imageStorageId !== previousImageStorageId))
    ) {
      await deleteStorageIfUnreferenced(ctx, previousImageStorageId);
    }

    // Reassignment notification — same transaction
    if (args.assigneeId !== undefined) {
      const next = {
        ...task,
        assigneeId: args.assigneeId || undefined,
      };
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

/** Task due dates are calendar dates, not timestamps; reject normalized/impossible days. */
function requireTaskDate(value: string): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("Due date must be a valid YYYY-MM-DD date");

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > (daysInMonth[month - 1] ?? 0)
  ) {
    throw new Error("Due date must be a valid YYYY-MM-DD date");
  }
}

async function deleteTaskCompletionPhotos(
  ctx: MutationCtx,
  taskId: Id<"tasks">,
  tenantId: Id<"tenants">,
) {
  const photos = await ctx.db
    .query("taskCompletionPhotos")
    .withIndex("by_task", (q) => q.eq("taskId", taskId))
    .take(6);
  if (photos.length > 5) {
    throw new Error(
      "Task has more than 5 completion photos; review the task before deleting it",
    );
  }
  if (photos.some((photo) => photo.tenantId !== tenantId)) {
    throw new Error("Task completion photo belongs to another tenant");
  }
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
    if (!mayManage)
      throw new Error(
        "Forbidden: only the creator or an admin can delete this task",
      );
    await deleteTaskCompletionPhotos(ctx, args.id, task.tenantId);
    await ctx.db.delete(args.id);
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
      await deleteTaskCompletionPhotos(ctx, task._id, task.tenantId);
      await ctx.db.delete(task._id);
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

  const roles = [
    ROLES.TENANT_ADMIN,
    ROLES.OFFICE_OPERATOR,
    ROLES.FIELD_OPERATOR,
    ROLES.COLLECTOR,
  ] as const;
  const staffByRole = await Promise.all(
    roles.map((role) =>
      ctx.db
        .query("users")
        .withIndex("by_tenant_role", (q) =>
          q.eq("tenantId", tenantId).eq("role", role),
        )
        .first(),
    ),
  );
  const admin = staffByRole[0] ?? staffByRole.find((user) => user !== null);
  if (!admin) return { seeded: false };
  const byRole = (role: (typeof roles)[number]) =>
    staffByRole[roles.indexOf(role)];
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
      description:
        "Cabinets TV-A and EL-1 — record all kWh readings before billing.",
      priority: "high",
      assigneeId: byRole(ROLES.FIELD_OPERATOR)?._id,
      dueDate: day(3),
    },
    {
      title: "Collect overdue bills in zone 3",
      description:
        "Visit clients with overdue balances and record cash collections.",
      priority: "urgent",
      assigneeId: byRole(ROLES.COLLECTOR)?._id,
      dueDate: day(1),
    },
    {
      title: "Review client account codes",
      description:
        "Make sure every active client has a code and address on file.",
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
