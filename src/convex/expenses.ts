import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantId, requireUser, canManageSettings, canManageExpenses, requireStaff, assertTenantActive } from "./roles";
import { ROLES } from "./schema";
import {
  EXPENSE_TEMPLATE,
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_COLORS,
} from "../lib/expenses";
import { createUploadIntent, consumeUploadIntent } from "./storageUploads";
import { deleteStorageIfUnreferenced } from "./storageReferences";
import { LIMITS } from "../lib/limits";

// ── Categories ───────────────────────────────────────────────────────────────

/** List the tenant's expense categories (template + custom), active only. */
export const listCategories = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return [];
    return await ctx.db
      .query("expenseCategories")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

/**
 * Ensure the predefined template categories exist for the tenant.
 * Idempotent — safe to call on every page load; inserts only what's missing.
 */
export const ensureTemplate = mutation({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return { inserted: 0 };
    const user = await requireUser(ctx);
    requireRoleStaff(user);

    // Admin intent wins: once a manager deletes/archives a predefined
    // category, the template seed stops re-inserting anything for this
    // tenant (it stays off — this is a one-way switch).
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    if (settings?.expenseTemplateDisabled) return { inserted: 0, disabled: true };
    // Already seeded at least once: nothing to do. Also closes the
    // StrictMode double-fire race (two concurrent loads both saw zero
    // categories and would each insert the whole template).
    if (settings?.expenseTemplateSeeded) return { inserted: 0, alreadySeeded: true };

    const existing = await ctx.db
      .query("expenseCategories")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const names = new Set(existing.map((c) => c.name));

    let inserted = 0;
    for (const t of EXPENSE_TEMPLATE) {
      if (names.has(t.name)) continue;
      await ctx.db.insert("expenseCategories", {
        tenantId,
        name: t.name,
        icon: t.icon,
        color: t.color,
        isTemplate: true,
        status: "active",
      });
      inserted++;
    }
    if (settings) {
      await ctx.db.patch(settings._id, { expenseTemplateSeeded: true });
    }
    return { inserted };
  },
});

export const createCategory = mutation({
  args: { name: v.string(), icon: v.optional(v.string()), color: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const name = args.name.trim();
    if (!name) throw new Error("Category name is required");
    if (name.length > LIMITS.name) throw new Error("Category name is too long");
    requireCategoryPresentation(args.icon ?? "Tag", args.color ?? "slate");

    const dup = await ctx.db
      .query("expenseCategories")
      .withIndex("by_tenant_name", (q) => q.eq("tenantId", tenantId).eq("name", name))
      .unique();
    if (dup) {
      if (dup.status === "archived") {
        await ctx.db.patch(dup._id, { status: "active" });
        return dup._id;
      }
      throw new Error(`Category "${name}" already exists`);
    }

    return await ctx.db.insert("expenseCategories", {
      tenantId,
      name,
      icon: args.icon ?? "Tag",
      color: args.color ?? "slate",
      isTemplate: false,
      status: "active",
    });
  },
});

/** Rename / restyle a category. Template categories keep their identity. */
export const updateCategory = mutation({
  args: {
    id: v.id("expenseCategories"),
    name: v.optional(v.string()),
    icon: v.optional(v.string()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const cat = await ctx.db.get(args.id);
    if (!cat) throw new Error("Category not found");
    await requireStaff(ctx, cat.tenantId);

    const patch: Partial<typeof cat> = {};
    if (args.name !== undefined) {
      const name = args.name.trim();
      if (!name) throw new Error("Category name is required");
      if (name.length > LIMITS.name) throw new Error("Category name is too long");
      if (name !== cat.name) {
        const used = await ctx.db
          .query("expenses")
          .withIndex("by_category", (q) => q.eq("categoryId", args.id))
          .first();
        if (used) throw new Error("Categories with recorded expenses cannot be renamed; archive this category and create a new one");
        const duplicate = await ctx.db
          .query("expenseCategories")
          .withIndex("by_tenant_name", (q) => q.eq("tenantId", cat.tenantId).eq("name", name))
          .first();
        if (duplicate && duplicate._id !== cat._id) throw new Error(`Category "${name}" already exists`);
      }
      patch.name = name;
    }
    if (args.icon !== undefined) {
      requireCategoryIcon(args.icon);
      patch.icon = args.icon;
    }
    if (args.color !== undefined) {
      requireCategoryColor(args.color);
      patch.color = args.color;
    }
    await ctx.db.patch(args.id, patch);
  },
});

/**
 * Archive a category. Never hard-deleted so historical expenses keep
 * their label. Template categories can be archived too.
 */
export const archiveCategory = mutation({
  args: { id: v.id("expenseCategories") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const cat = await ctx.db.get(args.id);
    if (!cat) return;
    await requireStaff(ctx, cat.tenantId);
    if (cat.isTemplate) {
      // Removing a predefined category disables the seed for the tenant.
      await disableExpenseSeed(ctx, cat.tenantId);
    }
    await ctx.db.patch(args.id, { status: "archived" });
  },
});

/**
 * Permanently delete a category — only when no expense references it.
 * Used by the category manager's delete action; the archive action remains
 * available for categories with history.
 */
export const deleteCategory = mutation({
  args: { id: v.id("expenseCategories") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const cat = await ctx.db.get(args.id);
    if (!cat) return;
    await requireStaff(ctx, cat.tenantId);

    const used = await ctx.db
      .query("expenses")
      .withIndex("by_category", (q) => q.eq("categoryId", args.id))
      .first();
    if (used) {
      throw new Error(
        `Category "${cat.name}" has recorded expenses — archive it instead to keep history`,
      );
    }
    if (cat.isTemplate) {
      // Removing a predefined category disables the seed for the tenant.
      await disableExpenseSeed(ctx, cat.tenantId);
    }
    await ctx.db.delete(args.id);
  },
});

/** One-way switch: after a manager removes a predefined category, the
 * template seed must never re-insert it on page load. Never throws. */
async function disableExpenseSeed(ctx: MutationCtx, tenantId: Id<"tenants">) {
  try {
    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    if (settings && !settings.expenseTemplateDisabled) {
      await ctx.db.patch(settings._id, { expenseTemplateDisabled: true });
    }
  } catch {
    // Seeding control must never break the user's delete/archive action.
  }
}

/**
 * Manager action: re-enable the predefined-category seed and insert any
 * missing template categories right away. This is the explicit undo for
 * the automatic seed shutdown caused by deleting a predefined category.
 */
export const restoreTemplate = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return { inserted: 0 };

    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    if (settings) {
      // Clearing the disabled flag re-arms the template; the seeded flag
      // must be cleared too or the inserts below would be skipped.
      await ctx.db.patch(settings._id, {
        expenseTemplateDisabled: false,
        expenseTemplateSeeded: false,
      });
    }

    const existing = await ctx.db
      .query("expenseCategories")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const byName = new Map(existing.map((c) => [c.name, c]));

    // Missing categories are inserted; archived predefined ones are
    // reactivated (restore means "put the defaults back").
    let inserted = 0;
    for (const t of EXPENSE_TEMPLATE) {
      const dup = byName.get(t.name);
      if (dup) {
        if (dup.status !== "active") {
          await ctx.db.patch(dup._id, { status: "active" });
          inserted++;
        }
        continue;
      }
      await ctx.db.insert("expenseCategories", {
        tenantId,
        name: t.name,
        icon: t.icon,
        color: t.color,
        isTemplate: true,
        status: "active",
      });
      inserted++;
    }
    return { inserted };
  },
});

// ── Expenses ─────────────────────────────────────────────────────────────────

/** Join an expense with its category + recorder for the table. */
function enrich(
  expense: Pick<
    Doc<"expenses">,
    "_id" | "categoryId" | "amount" | "currency" | "date" | "description" | "refCode" | "recordedBy" | "createdAt"
  >,
  category: Pick<Doc<"expenseCategories">, "_id" | "name" | "icon" | "color"> | null,
  recorder: Pick<Doc<"users">, "_id" | "name" | "phone"> | null,
) {
  return {
    ...expense,
    categoryName: category?.name ?? "Unknown",
    categoryIcon: category?.icon ?? "Tag",
    categoryColor: category?.color ?? "slate",
    recorderName: recorder?.name ?? recorder?.phone ?? "—",
  };
}

/** List tenant expenses joined with category + recorder names + attachment URL. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return [];

    const rows = await ctx.db
      .query("expenses")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();

    const categoryIds = [...new Set(rows.map((row) => row.categoryId))];
    const recorderIds = [...new Set(rows.map((row) => row.recordedBy))];
    const [categoryRows, recorderRows] = await Promise.all([
      Promise.all(categoryIds.map((id) => ctx.db.get(id))),
      Promise.all(recorderIds.map((id) => ctx.db.get(id))),
    ]);
    const categoriesById = new Map(categoryRows
      .filter((row): row is Doc<"expenseCategories"> => row !== null && row.tenantId === tenantId)
      .map((row) => [row._id, row]));
    const recordersById = new Map(recorderRows
      .filter((row): row is Doc<"users"> => row !== null && (row.tenantId === tenantId || row.role === ROLES.PLATFORM_ADMIN))
      .map((row) => [row._id, row]));
    const out = await Promise.all(rows.map(async (x) => ({
      ...enrich(x, categoriesById.get(x.categoryId) ?? null, recordersById.get(x.recordedBy) ?? null),
      dueDate: x.dueDate,
      status: x.status ?? "pending",
      attachmentUrl: x.attachmentId ? await ctx.storage.getUrl(x.attachmentId) : undefined,
    })));
    out.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    return out;
  },
});

export const requireCents = (n: number) => {
  if (!Number.isSafeInteger(n) || n <= 0) {
    throw new Error("Amount must be a positive integer of cents");
  }
};

function requireCategoryPresentation(icon: string, color: string): void {
  requireCategoryIcon(icon);
  requireCategoryColor(color);
}

function requireCategoryIcon(icon: string): void {
  if (!EXPENSE_CATEGORY_ICONS.some((allowed) => allowed === icon)) {
    throw new Error("Unsupported expense category icon");
  }
}

function requireCategoryColor(color: string): void {
  if (!EXPENSE_CATEGORY_COLORS.some((allowed) => allowed === color)) {
    throw new Error("Unsupported expense category color");
  }
}

function requireExpenseTextLengths(input: {
  description?: string;
  refCode?: string;
}): void {
  if (input.description !== undefined && input.description.length > LIMITS.shortText) {
    throw new Error(`Description is too long (max ${LIMITS.shortText} characters)`);
  }
  if (input.refCode !== undefined && input.refCode.length > LIMITS.refCode) {
    throw new Error(`Reference is too long (max ${LIMITS.refCode} characters)`);
  }
}

export function requireExpenseDate(value: string, label = "Date"): void {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`${label} must be a valid YYYY-MM-DD date`);

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`${label} must be a valid YYYY-MM-DD date`);
  }
}

export const create = mutation({
  args: {
    categoryId: v.id("expenseCategories"),
    amount: v.number(),
    currency: v.union(v.literal("USD"), v.literal("LBP")),
    date: v.string(),
    description: v.optional(v.string()),
    refCode: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    status: v.optional(v.union(v.literal("pending"), v.literal("paid"))),
    attachmentId: v.optional(v.string()),
    attachmentIntentId: v.optional(v.id("uploadIntents")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageExpenses(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    requireCents(args.amount);
    requireExpenseDate(args.date);
    if (args.dueDate) requireExpenseDate(args.dueDate, "Due date");
    requireExpenseTextLengths(args);
    const cat = await ctx.db.get(args.categoryId);
    if (!cat || cat.tenantId !== tenantId) throw new Error("Category not found in your tenant");
    if (cat.status !== "active") throw new Error("Category is archived");
    let attachmentId: Id<"_storage"> | undefined;
    if (args.attachmentId !== undefined) {
      attachmentId = ctx.db.system.normalizeId("_storage", args.attachmentId) ?? undefined;
      if (!attachmentId) throw new Error("Invalid expense attachment reference");
      if (!args.attachmentIntentId) throw new Error("Upload authorization is required");
      await consumeUploadIntent(ctx, {
        intentId: args.attachmentIntentId,
        storageId: attachmentId,
        tenantId,
        userId: user._id,
        kind: "expenseAttachment",
      });
    } else if (args.attachmentIntentId) {
      throw new Error("Upload intent has no attachment");
    }

    return await ctx.db.insert("expenses", {
      tenantId,
      categoryId: args.categoryId,
      amount: args.amount,
      currency: args.currency,
      date: args.date,
      description: args.description?.trim() || undefined,
      refCode: args.refCode?.trim() || undefined,
      dueDate: args.dueDate || undefined,
      status: args.status ?? "pending",
      attachmentId,
      recordedBy: user._id,
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("expenses"),
    categoryId: v.optional(v.id("expenseCategories")),
    amount: v.optional(v.number()),
    currency: v.optional(v.union(v.literal("USD"), v.literal("LBP"))),
    date: v.optional(v.string()),
    description: v.optional(v.string()),
    refCode: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    status: v.optional(v.union(v.literal("pending"), v.literal("paid"))),
    attachmentId: v.optional(v.string()),
    attachmentIntentId: v.optional(v.id("uploadIntents")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageExpenses(user);
    const row = await ctx.db.get(args.id);
    if (!row) throw new Error("Expense not found");
    await requireStaff(ctx, row.tenantId);

    const patch: Partial<typeof row> = { updatedAt: Date.now() };
    const previousAttachmentId = row.attachmentId;
    requireExpenseTextLengths(args);
    if (args.categoryId !== undefined) {
      const cat = await ctx.db.get(args.categoryId);
      if (!cat || cat.tenantId !== row.tenantId) throw new Error("Category not found in your tenant");
      if (cat.status !== "active" && args.categoryId !== row.categoryId) {
        throw new Error("Category is archived");
      }
      patch.categoryId = args.categoryId;
    }
    if (args.amount !== undefined) {
      requireCents(args.amount);
      patch.amount = args.amount;
    }
    if (args.currency !== undefined) patch.currency = args.currency;
    if (args.date !== undefined) {
      requireExpenseDate(args.date);
      patch.date = args.date;
    }
    if (args.description !== undefined) patch.description = args.description.trim() || undefined;
    if (args.refCode !== undefined) patch.refCode = args.refCode.trim() || undefined;
    if (args.dueDate !== undefined) {
      if (args.dueDate) requireExpenseDate(args.dueDate, "Due date");
      patch.dueDate = args.dueDate || undefined;
    }
    if (args.status !== undefined) patch.status = args.status;
    if (args.attachmentId !== undefined) {
      const nextAttachmentId = ctx.db.system.normalizeId("_storage", args.attachmentId);
      if (!nextAttachmentId) throw new Error("Invalid expense attachment reference");
      if (!args.attachmentIntentId) throw new Error("Upload authorization is required");
      await consumeUploadIntent(ctx, {
        intentId: args.attachmentIntentId,
        storageId: nextAttachmentId,
        tenantId: row.tenantId,
        userId: user._id,
        kind: "expenseAttachment",
      });
      patch.attachmentId = nextAttachmentId;
    } else if (args.attachmentIntentId) {
      throw new Error("Upload intent has no attachment");
    }
    await ctx.db.patch(args.id, patch);
    if (
      previousAttachmentId &&
      args.attachmentId !== undefined &&
      args.attachmentId !== previousAttachmentId
    ) {
      await deleteStorageIfUnreferenced(ctx, previousAttachmentId);
    }
  },
});

/** Short-lived upload URL for expense attachments (receipt/invoice files). */
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    canManageExpenses(user);
    await assertTenantActive(ctx, user);
    if (!user.tenantId) throw new Error("No tenant assigned to this account");
    return await createUploadIntent(ctx, {
      tenantId: user.tenantId,
      userId: user._id,
      kind: "expenseAttachment",
    });
  },
});

export const remove = mutation({
  args: { id: v.id("expenses") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageExpenses(user);
    const row = await ctx.db.get(args.id);
    if (!row) return;
    await requireStaff(ctx, row.tenantId);
    await ctx.db.delete(args.id);
    if (row.attachmentId) {
      await deleteStorageIfUnreferenced(ctx, row.attachmentId);
    }
  },
});

// ── Internal (demo seeding) ──────────────────────────────────────────────────

/**
 * Core seeding used by demo data. Idempotent — no-ops when the tenant
 * already has expense categories. Callable from other server modules.
 */
export async function seedExpensesCore(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
): Promise<{ seeded: boolean }> {
  // Admin intent wins here too: a tenant that deliberately emptied its
  // categories must not have them resurrected by a demo reseed.
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (settings?.expenseTemplateDisabled) return { seeded: false };

  const existing = await ctx.db
    .query("expenseCategories")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .first();
  if (existing) return { seeded: false };

  const catIds = new Map<string, Id<"expenseCategories">>();
  for (const t of EXPENSE_TEMPLATE) {
    const id = await ctx.db.insert("expenseCategories", {
      tenantId,
      name: t.name,
      icon: t.icon,
      color: t.color,
      isTemplate: true,
      status: "active",
    });
    catIds.set(t.name, id);
  }

  // A few realistic sample expenses in the current month
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const samples: [string, number, "USD" | "LBP", string, string][] = [
    ["Fuel", 4500, "USD", `${ym}-03`, "Generator diesel refill"],
    ["Oil change", 1800, "USD", `${ym}-08`, "Generator oil + filter"],
    ["Switch replacement", 1200, "USD", `${ym}-12`, "SW-002 replaced (burnt)"],
    ["Maintenance", 150000, "LBP", `${ym}-15`, "Cabinet EL-1 wiring"],
    ["Transport", 900, "USD", `${ym}-18`, "Technician site visits"],
  ];
  const admin = await ctx.db
    .query("users")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .first();
  if (!admin) return { seeded: true };
  for (const [cat, amount, currency, date, description] of samples) {
    const categoryId = catIds.get(cat);
    if (!categoryId) continue;
    await ctx.db.insert("expenses", {
      tenantId,
      categoryId,
      amount,
      currency,
      date,
      description,
      recordedBy: admin._id,
      createdAt: Date.now(),
    });
  }
  return { seeded: true };
}

/**
 * Mobile dashboard summary: total expenses (USD + LBP) for day / week /
 * month ranges in one query, so the app can switch ranges without extra
 * round-trips. Range windows end "now"; day = last 24h from local midnight
 * is intentionally simple (server-time based) for demo purposes.
 */
export const summary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) {
      return { day: 0, week: 0, month: 0, dayLbp: 0, weekLbp: 0, monthLbp: 0, currency: "USD" };
    }
    const now = Date.now();
    const DAY = 86_400_000;
    const rows = await ctx.db
      .query("expenses")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    let day = 0, week = 0, month = 0, dayLbp = 0, weekLbp = 0, monthLbp = 0;
    for (const x of rows) {
      const t = Date.parse(`${x.date}T00:00:00Z`);
      if (Number.isNaN(t)) continue;
      const age = now - t;
      if (age <= 1 * DAY) {
        if (x.currency === "LBP") dayLbp += x.amount; else day += x.amount;
      }
      if (age <= 7 * DAY) {
        if (x.currency === "LBP") weekLbp += x.amount; else week += x.amount;
      }
      if (age <= 31 * DAY) {
        if (x.currency === "LBP") monthLbp += x.amount; else month += x.amount;
      }
    }
    return { day, week, month, dayLbp, weekLbp, monthLbp, currency: "USD" };
  },
});

/** Internal wrapper for the bulk demo seeder (CLI actions can't touch db). */
export const seedExpensesInternal = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    return await seedExpensesCore(ctx, args.tenantId);
  },
});

/** Staff-role gate helper (same set as canManageSettings). */
function requireRoleStaff(user: { role?: string }) {
  if (
    user.role !== ROLES.TENANT_ADMIN &&
    user.role !== ROLES.PLATFORM_ADMIN &&
    user.role !== ROLES.OFFICE_OPERATOR
  ) {
    throw new Error("Forbidden: staff only");
  }
}
