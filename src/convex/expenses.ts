import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, mutation } from "./_generated/server";
import {
  mutation as aggregateMutation,
  internalMutation as aggregateInternalMutation,
} from "./overviewAggregates";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantId, requireUser, canManageSettings, canManageExpenses, requireStaff, assertTenantActive } from "./roles";
import { ROLES, currencyValidator } from "./schema";
import {
  EXPENSE_TEMPLATE,
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_COLORS,
} from "../lib/expenses";
import { createUploadIntent, consumeUploadIntent, getVerifiedStorageUrl } from "./storageUploads";
import { deleteStorageIfUnreferenced } from "./storageReferences";
import { audit } from "./events";
import { LIMITS } from "../lib/limits";
import { countTenantExpenseRecords, queryTenantExpenseSummary } from "./financialAggregates";
import { expenseAnalyticsRollupReady, expenseDirectoryCountRollupReady } from "./overviewRollups";

const MAX_EXPENSE_CATEGORIES = 500;

async function loadTenantExpenseCategories(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
) {
  const rows = await ctx.db
    .query("expenseCategories")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .take(MAX_EXPENSE_CATEGORIES + 1);
  if (rows.length > MAX_EXPENSE_CATEGORIES) {
    throw new Error("Expense category directory exceeds the safe limit of 500; contact support to review category history.");
  }
  return rows;
}

// ── Categories ───────────────────────────────────────────────────────────────

/** List the tenant's expense categories (template + custom), active only. */
export const listCategories = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return [];
    return await loadTenantExpenseCategories(ctx, tenantId);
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

    const existing = await loadTenantExpenseCategories(ctx, tenantId);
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
    const existing = await loadTenantExpenseCategories(ctx, tenantId);
    if (settings) {
      // Clearing the disabled flag re-arms the template; the seeded flag
      // must be cleared too or the inserts below would be skipped.
      await ctx.db.patch(settings._id, {
        expenseTemplateDisabled: false,
        expenseTemplateSeeded: false,
      });
    }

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
const MAX_EXPENSE_PAGE_SIZE = 50;
const LEGACY_EXPENSE_LIST_LIMIT = 1_000;
const MAX_EXPENSE_SUMMARY_FALLBACK_ROWS = 1_500;

function unavailableExpenseSummary() {
  return {
    available: false as const,
    day: 0,
    week: 0,
    month: 0,
    dayLbp: 0,
    weekLbp: 0,
    monthLbp: 0,
    currency: "USD" as const,
  };
}

async function enrichExpenseRows(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  rows: Doc<"expenses">[],
) {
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
  return await Promise.all(rows.map(async (expense) => {
    const attachmentUrl = expense.attachmentId
      ? await getVerifiedStorageUrl(ctx, {
          storageId: expense.attachmentId,
          tenantId,
          kind: "expenseAttachment",
        })
      : null;
    const attachmentAvailable = attachmentUrl !== null;
    return {
      ...enrich(expense, categoriesById.get(expense.categoryId) ?? null, recordersById.get(expense.recordedBy) ?? null),
      dueDate: expense.dueDate,
      status: expense.status ?? "pending",
      attachmentPresent: expense.attachmentId !== undefined,
      attachmentAvailable,
      attachmentUrl: attachmentUrl ?? undefined,
    };
  }));
}

/** Legacy compatibility read. New pages should use listPage. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return [];

    const rows = await ctx.db.query("expenses")
      .withIndex("by_tenant_date", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(LEGACY_EXPENSE_LIST_LIMIT + 1);
    if (rows.length > LEGACY_EXPENSE_LIST_LIMIT) {
      throw new Error("Expense history exceeds the one-shot limit; use the paginated expense feed");
    }
    return await enrichExpenseRows(ctx, tenantId, rows);
  },
});

/** Tenant-scoped expense feed; resolves labels and attachment URLs only per page. */
export const listPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    year: v.optional(v.number()),
    month: v.optional(v.number()),
    currency: v.optional(currencyValidator),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return { page: [], isDone: true, continueCursor: "" };

    if (args.year !== undefined && (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999)) {
      throw new Error("Invalid expense year");
    }
    if (args.month !== undefined && (!Number.isInteger(args.month) || args.month < 1 || args.month > 12)) {
      throw new Error("Invalid expense month");
    }
    if (args.month !== undefined && args.year === undefined) {
      throw new Error("Choose a year before filtering expenses by month");
    }

    const dateBounds = args.year === undefined ? undefined : args.month === undefined
      ? { from: String(args.year) + "-01-01", to: String(args.year) + "-12-31" }
      : {
          from: String(args.year) + "-" + String(args.month).padStart(2, "0") + "-01",
          to: String(args.year) + "-" + String(args.month).padStart(2, "0") + "-" +
            String(new Date(Date.UTC(args.year, args.month, 0)).getUTCDate()).padStart(2, "0"),
        };
    const needle = args.search?.trim();
    const currency = args.currency;
    const pageSize = Math.max(1, Math.min(args.paginationOpts.numItems, MAX_EXPENSE_PAGE_SIZE));
    let result;
    if (needle && needle.length >= 2) {
      let indexed = ctx.db.query("expenses").withSearchIndex("search_description", (q) => {
        const search = q.search("description", needle).eq("tenantId", tenantId);
        return currency ? search.eq("currency", currency) : search;
      });
      if (dateBounds) {
        indexed = indexed.filter((q) => q.and(
          q.gte(q.field("date"), dateBounds.from),
          q.lte(q.field("date"), dateBounds.to),
        ));
      }
      result = await indexed.paginate({ ...args.paginationOpts, numItems: pageSize });
    } else {
      const indexed = currency
        ? ctx.db.query("expenses").withIndex("by_tenant_currency_date", (q) => {
            const range = q.eq("tenantId", tenantId).eq("currency", currency);
            return dateBounds
              ? range.gte("date", dateBounds.from).lte("date", dateBounds.to)
              : range;
          })
        : ctx.db.query("expenses").withIndex("by_tenant_date", (q) => {
            const range = q.eq("tenantId", tenantId);
            return dateBounds
              ? range.gte("date", dateBounds.from).lte("date", dateBounds.to)
              : range;
          });
      result = await indexed.order("desc").paginate({ ...args.paginationOpts, numItems: pageSize });
    }
    return {
      ...result,
      page: await enrichExpenseRows(ctx, tenantId, result.page),
    };
  },
});

const MAX_EXPENSE_DIRECTORY_COUNT = 5_000;
const expenseStatusValidator = v.union(v.literal("pending"), v.literal("paid"));

/** Exact count for the active directory filters, bounded until its rollup is ready. */
export const directoryCount = query({
  args: {
    year: v.optional(v.number()),
    month: v.optional(v.number()),
    currency: v.optional(currencyValidator),
    status: v.optional(expenseStatusValidator),
  },
  returns: v.union(
    v.object({ available: v.literal(true), totalRecordCount: v.number() }),
    v.object({ available: v.literal(false), totalRecordCount: v.null() }),
  ),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageExpenses(user);
    if (!tenantId) return { available: true as const, totalRecordCount: 0 };
    if (args.year !== undefined && (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999)) {
      throw new Error("Invalid expense year");
    }
    if (args.month !== undefined && (!Number.isInteger(args.month) || args.month < 1 || args.month > 12)) {
      throw new Error("Invalid expense month");
    }

    if (await expenseDirectoryCountRollupReady(ctx)) {
      return {
        available: true as const,
        totalRecordCount: await countTenantExpenseRecords(ctx, tenantId, args),
      };
    }

    const rows = await ctx.db.query("expenses")
      .withIndex("by_tenant_date", (q) => q.eq("tenantId", tenantId))
      .take(MAX_EXPENSE_DIRECTORY_COUNT + 1);
    if (rows.length > MAX_EXPENSE_DIRECTORY_COUNT) {
      return { available: false as const, totalRecordCount: null };
    }
    return {
      available: true as const,
      totalRecordCount: rows.filter((expense) =>
        (args.year === undefined || Number(expense.date.slice(0, 4)) === args.year) &&
        (args.month === undefined || Number(expense.date.slice(5, 7)) === args.month) &&
        (args.currency === undefined || expense.currency === args.currency) &&
        (args.status === undefined || (expense.status ?? "pending") === args.status),
      ).length,
    };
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

export const create = aggregateMutation({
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

    const status = args.status ?? "pending";
    const expenseId = await ctx.db.insert("expenses", {
      tenantId,
      categoryId: args.categoryId,
      amount: args.amount,
      currency: args.currency,
      date: args.date,
      description: args.description?.trim() || undefined,
      refCode: args.refCode?.trim() || undefined,
      dueDate: args.dueDate || undefined,
      status,
      attachmentId,
      recordedBy: user._id,
      createdAt: Date.now(),
    });
    await audit(ctx, {
      tenantId,
      type: "expense.created",
      entity: "expenses",
      entityId: expenseId,
      actorId: user._id,
      summary: `Expense created: ${args.amount} ${args.currency} minor units, ${args.date}, ${status}`,
    });
    return expenseId;
  },
});

export const update = aggregateMutation({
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
    const changes: string[] = [];
    requireExpenseTextLengths(args);
    if (args.categoryId !== undefined) {
      const cat = await ctx.db.get(args.categoryId);
      if (!cat || cat.tenantId !== row.tenantId) throw new Error("Category not found in your tenant");
      if (cat.status !== "active" && args.categoryId !== row.categoryId) {
        throw new Error("Category is archived");
      }
      patch.categoryId = args.categoryId;
      if (args.categoryId !== row.categoryId) changes.push("category changed");
    }
    if (args.amount !== undefined) {
      requireCents(args.amount);
      patch.amount = args.amount;
    }
    if (args.currency !== undefined) patch.currency = args.currency;
    const nextAmount = args.amount ?? row.amount;
    const nextCurrency = args.currency ?? row.currency;
    if (nextAmount !== row.amount || nextCurrency !== row.currency) {
      changes.push(`amount ${row.amount} ${row.currency} minor units → ${nextAmount} ${nextCurrency} minor units`);
    }
    if (args.date !== undefined) {
      requireExpenseDate(args.date);
      patch.date = args.date;
      if (args.date !== row.date) changes.push(`date ${row.date} → ${args.date}`);
    }
    if (args.description !== undefined) {
      patch.description = args.description.trim() || undefined;
      if (patch.description !== row.description) changes.push("description changed");
    }
    if (args.refCode !== undefined) {
      patch.refCode = args.refCode.trim() || undefined;
      if (patch.refCode !== row.refCode) changes.push("reference changed");
    }
    if (args.dueDate !== undefined) {
      if (args.dueDate) requireExpenseDate(args.dueDate, "Due date");
      patch.dueDate = args.dueDate || undefined;
      const nextDueDate = args.dueDate || undefined;
      if (nextDueDate !== row.dueDate) changes.push(`due date ${row.dueDate ?? "none"} → ${nextDueDate ?? "none"}`);
    }
    if (args.status !== undefined) {
      patch.status = args.status;
      if (args.status !== (row.status ?? "pending")) changes.push(`status ${row.status ?? "pending"} → ${args.status}`);
    }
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
      if (nextAttachmentId !== previousAttachmentId) changes.push("attachment replaced");
    } else if (args.attachmentIntentId) {
      throw new Error("Upload intent has no attachment");
    }
    await ctx.db.patch(args.id, patch);
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: row.tenantId,
        type: "expense.updated",
        entity: "expenses",
        entityId: row._id,
        actorId: user._id,
        summary: `Expense updated: ${changes.join("; ")}`,
      });
    }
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

export const remove = aggregateMutation({
  args: { id: v.id("expenses") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageExpenses(user);
    const row = await ctx.db.get(args.id);
    if (!row) return;
    await requireStaff(ctx, row.tenantId);
    await ctx.db.delete(args.id);
    await audit(ctx, {
      tenantId: row.tenantId,
      type: "expense.deleted",
      entity: "expenses",
      entityId: row._id,
      actorId: user._id,
      summary: `Expense deleted: ${row.amount} ${row.currency} minor units, ${row.date}, ${row.status ?? "pending"}`,
    });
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
      return { available: true as const, day: 0, week: 0, month: 0, dayLbp: 0, weekLbp: 0, monthLbp: 0, currency: "USD" as const };
    }
    const now = Date.now();
    const DAY = 86_400_000;
    if (await expenseAnalyticsRollupReady(ctx)) {
      return await queryTenantExpenseSummary(ctx, tenantId, now);
    }

    const cutoff = now - 31 * DAY;
    const cutoffDate = new Date(cutoff);
    const cutoffMidnight = Date.UTC(
      cutoffDate.getUTCFullYear(), cutoffDate.getUTCMonth(), cutoffDate.getUTCDate(),
    );
    const earliestDate = new Date(cutoffMidnight < cutoff ? cutoffMidnight + DAY : cutoffMidnight)
      .toISOString().slice(0, 10);
    const rows = await ctx.db
      .query("expenses")
      .withIndex("by_tenant_date", (q) => q.eq("tenantId", tenantId).gte("date", earliestDate))
      .order("desc")
      .take(MAX_EXPENSE_SUMMARY_FALLBACK_ROWS + 1);
    if (rows.length > MAX_EXPENSE_SUMMARY_FALLBACK_ROWS) {
      return unavailableExpenseSummary();
    }
    const today = new Date(now).toISOString().slice(0, 10);
    let day = 0, week = 0, month = 0, dayLbp = 0, weekLbp = 0, monthLbp = 0;
    for (const x of rows) {
      if (!Number.isSafeInteger(x.amount) || x.amount <= 0) {
        return unavailableExpenseSummary();
      }
      try {
        requireExpenseDate(x.date);
      } catch {
        return unavailableExpenseSummary();
      }
      if (x.date > today) continue;
      const t = Date.parse(`${x.date}T00:00:00Z`);
      if (Number.isNaN(t)) return unavailableExpenseSummary();
      const age = now - t;
      if (age <= 1 * DAY) {
        if (x.currency === "LBP") dayLbp += x.amount; else day += x.amount;
        if (!Number.isSafeInteger(x.currency === "LBP" ? dayLbp : day)) return unavailableExpenseSummary();
      }
      if (age <= 7 * DAY) {
        if (x.currency === "LBP") weekLbp += x.amount; else week += x.amount;
        if (!Number.isSafeInteger(x.currency === "LBP" ? weekLbp : week)) return unavailableExpenseSummary();
      }
      if (age <= 31 * DAY) {
        if (x.currency === "LBP") monthLbp += x.amount; else month += x.amount;
        if (!Number.isSafeInteger(x.currency === "LBP" ? monthLbp : month)) return unavailableExpenseSummary();
      }
    }
    return { available: true as const, day, week, month, dayLbp, weekLbp, monthLbp, currency: "USD" as const };
  },
});

/** Internal wrapper for the bulk demo seeder (CLI actions can't touch db). */
export const seedExpensesInternal = aggregateInternalMutation({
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
