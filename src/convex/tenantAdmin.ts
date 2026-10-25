import { v } from "convex/values";
import { anyApi } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  action,
  internalQuery,
  mutation,
  query,
  type QueryCtx,
} from "./_generated/server";
import { internalMutation as aggregateInternalMutation } from "./overviewAggregates";
import { internalMutation } from "./_generated/server";
import { ROLES } from "./schema";
import { assertPasswordReady } from "./roles";
import { audit } from "./events";
import { deleteStorageIfUnreferenced } from "./storageReferences";
import type { Doc, Id } from "./_generated/dataModel";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

// ── Tenant-scoped tables ─────────────────────────────────────────────────────

/**
 * Every tenant-scoped table with the index that targets its tenantId. Child /
 * audit tables come first for readability; order is not semantically required
 * because Convex has no foreign keys. Excluded on purpose:
 * - "users": handled separately (platform admins operating as this tenant
 *   must NOT be deleted — only their active-tenant context is cleared).
 * - "counters": no tenantId field; keyed by a tenant-prefixed key and
 *   cleaned through the `by_key` index range in the chunk mutation.
 */
export const TENANT_TABLES = [
  { table: "payments", index: "by_tenant_status" },
  { table: "readings", index: "by_tenant_period" },
  { table: "messageLog", index: "by_tenant" },
  { table: "notifications", index: "by_tenant" },
  { table: "analystRuns", index: "by_tenant_recent" },
  { table: "billGenerationJobs", index: "by_tenant_period_created" },
  { table: "expenses", index: "by_tenant" },
  { table: "expenseCategories", index: "by_tenant" },
  { table: "tasks", index: "by_tenant" },
  { table: "taskCompletionPhotos", index: "by_tenant" },
  { table: "taskTemplates", index: "by_tenant" },
  { table: "messageTemplates", index: "by_tenant" },
  { table: "uploads", index: "by_tenant" },
  { table: "uploadIntents", index: "by_tenant" },
  { table: "tvCables", index: "by_tenant" },
  { table: "switches", index: "by_tenant" },
  { table: "bills", index: "by_tenant" },
  { table: "clients", index: "by_tenant" },
  { table: "zoneStaffAssignments", index: "by_tenant" },
  { table: "events", index: "by_tenant_recent" },
  { table: "internalNotes", index: "by_tenant" },
  { table: "cabinets", index: "by_tenant" },
  { table: "jobLogs", index: "by_tenant_recent" },
  { table: "settings", index: "by_tenant" },
] as const;

/** Only the categories displayed in the tenant data dialog are summarized. */
const TENANT_STATS_TABLES = [
  { table: "clients", index: "by_tenant" },
  { table: "bills", index: "by_tenant" },
  { table: "payments", index: "by_tenant_status" },
  { table: "readings", index: "by_tenant_period" },
  { table: "switches", index: "by_tenant" },
  { table: "tvCables", index: "by_tenant" },
  { table: "cabinets", index: "by_tenant" },
  { table: "tasks", index: "by_tenant" },
  { table: "expenses", index: "by_tenant" },
] as const;
type TenantTableName = (typeof TENANT_TABLES)[number]["table"];
type TenantTableDoc = Doc<TenantTableName>;

/** Keep each table's index name checked against the generated Convex schema. */
async function tenantRows(
  ctx: QueryCtx,
  table: TenantTableName,
  tenantId: Id<"tenants">,
  limit: number,
): Promise<TenantTableDoc[]> {
  switch (table) {
    case "payments": return await ctx.db.query("payments").withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "readings": return await ctx.db.query("readings").withIndex("by_tenant_period", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "messageLog": return await ctx.db.query("messageLog").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "notifications": return await ctx.db.query("notifications").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "analystRuns": return await ctx.db.query("analystRuns").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "billGenerationJobs": return await ctx.db.query("billGenerationJobs").withIndex("by_tenant_period_created", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "expenses": return await ctx.db.query("expenses").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "expenseCategories": return await ctx.db.query("expenseCategories").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "tasks": return await ctx.db.query("tasks").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "taskCompletionPhotos": return await ctx.db.query("taskCompletionPhotos").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "taskTemplates": return await ctx.db.query("taskTemplates").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "messageTemplates": return await ctx.db.query("messageTemplates").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "uploads": return await ctx.db.query("uploads").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "uploadIntents": return await ctx.db.query("uploadIntents").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "tvCables": return await ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "switches": return await ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "bills": return await ctx.db.query("bills").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "clients": return await ctx.db.query("clients").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "zoneStaffAssignments": return await ctx.db.query("zoneStaffAssignments").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "events": return await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "internalNotes": return await ctx.db.query("internalNotes").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "cabinets": return await ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "jobLogs": return await ctx.db.query("jobLogs").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).take(limit);
    case "settings": return await ctx.db.query("settings").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(limit);
    default: {
      const exhaustive: never = table;
      throw new Error(`Tenant deletion table is missing a typed query: ${exhaustive}`);
    }
  }
}

function storageIdFor(row: TenantTableDoc): Id<"_storage"> | undefined {
  if ("storageId" in row) return row.storageId;
  if ("attachmentId" in row) return row.attachmentId;
  if ("imageStorageId" in row) return row.imageStorageId;
  if ("photoStorageId" in row) return row.photoStorageId;
  return undefined;
}

// Actions are limited to ten minutes. Keep one public invocation far below
// that ceiling and let the authenticated UI resume with another call.
const DELETE_CHUNKS_PER_ACTION = 100;
const USER_AUTH_CHILD_PAGE_SIZE = 25;
const PLATFORM_CONTEXTS_PER_FINALIZE = 100;

// ── Queries ──────────────────────────────────────────────────────────────────

/**
 * Per-table row counts for ONE tenant. Platform admins only.
 *
 * Like platform:statsAllTablesInternal, counts must stay inside the
 * per-transaction document-read budget (32k), so the web UI calls this once
 * per tenant (one query per row) instead of counting all tenants at once.
 */
export const stats = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const caller = await ctx.db.get(userId);
    if (!caller || caller.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: platform admins only");
    }
    assertPasswordReady(caller);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) return null;

    const MAX_EXACT_STATS_ROWS = 500;
    const counts: Record<string, number | "500+" | null> = {};
    for (const { table, index } of TENANT_STATS_TABLES) {
      if (!index) {
        counts[table] = null;
        continue;
      }
      const rows = await tenantRows(ctx, table, args.tenantId, MAX_EXACT_STATS_ROWS + 1);
      counts[table] = rows.length > MAX_EXACT_STATS_ROWS ? "500+" : rows.length;
    }
    // Staff/customer accounts of this tenant. Platform admins operating as
    // this tenant are not tenant data — don't count them.
    const tenantUsers = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .take(MAX_EXACT_STATS_ROWS + 1);
    // If a page cap is reached, the platform-context exclusion means the
    // truncated sample cannot prove a safe lower bound for actual members.
    counts.users = tenantUsers.length > MAX_EXACT_STATS_ROWS
      ? null
      : tenantUsers.filter((u) => u.role !== ROLES.PLATFORM_ADMIN).length;

    return {
      name: tenant.name,
      archived: tenant.archived ?? false,
      createdAt: tenant.createdAt,
      counts,
    };
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

/**
 * Soft-archive (or restore) a tenant. Platform admins only. Archiving keeps
 * data intact but blocks tenant members from normal workspace access;
 * platform admins can still inspect/restore it. Deletion is separate and
 * irreversible.
 */
export const setArchived = mutation({
  args: { tenantId: v.id("tenants"), archived: v.boolean() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const caller = await ctx.db.get(userId);
    if (!caller || caller.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: platform admins only");
    }
    assertPasswordReady(caller);
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw new Error("Tenant not found");
    if (tenant.deletionStartedAt !== undefined && !args.archived) {
      throw new Error("A workspace deletion is in progress and cannot be restored");
    }
    const wasArchived = tenant.archived ?? false;
    if (wasArchived === args.archived) return null;
    await ctx.db.patch(
      args.tenantId,
      args.archived
        ? { archived: true, archivedAt: Date.now() }
        : // patching undefined removes the field entirely.
          { archived: false, archivedAt: undefined },
    );
    await audit(ctx, {
      tenantId: args.tenantId,
      type: args.archived ? "tenant.archived" : "tenant.restored",
      entity: "tenants",
      entityId: args.tenantId,
      actorId: userId,
      summary: args.archived ? "Workspace archived by platform administrator" : "Workspace restored by platform administrator",
    });
    return null;
  },
});

export const setArchivedInternal = internalMutation({
  args: { tenantId: v.id("tenants"), archived: v.boolean() },
  handler: async (ctx, args) => {
    await ctx.db.patch(
      args.tenantId,
      args.archived
        ? { archived: true, archivedAt: Date.now() }
        : { archived: false, archivedAt: undefined },
    );
  },
});

// ── Deletion internals ───────────────────────────────────────────────────────

/** Internal: fetch a tenant row for the delete action. */
export const getTenantInternal = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.tenantId);
  },
});

/**
 * Lock a workspace before deleting rows over multiple transactions. Tenant
 * members and platform-admin workspace contexts are blocked from further
 * reads/writes; the platform actor is returned to the platform overview.
 */
export const beginTenantDeletionInternal = internalMutation({
  args: { tenantId: v.id("tenants"), actorId: v.id("users") },
  handler: async (ctx, args) => {
    const [tenant, actor] = await Promise.all([
      ctx.db.get(args.tenantId),
      ctx.db.get(args.actorId),
    ]);
    if (!tenant) throw new Error("Tenant not found");
    if (!actor || actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: platform admins only");
    }
    assertPasswordReady(actor);
    if (tenant.deletionStartedAt === undefined) {
      const now = Date.now();
      await ctx.db.patch(args.tenantId, {
        archived: true,
        archivedAt: tenant.archivedAt ?? now,
        deletionStartedAt: now,
      });
    }
    if (actor.tenantId === args.tenantId) {
      await ctx.db.patch(actor._id, { tenantId: undefined });
    }
    return { startedAt: tenant.deletionStartedAt ?? Date.now() };
  },
});

/**
 * Delete ONE chunk (up to `limit` rows total) of a tenant's data:
 * tenant-scoped tables, prefixed counters, then tenant users together with
 * their auth accounts/sessions/tokens. Called in a loop by deleteTenant until
 * it reports 0 deleted — a large tenant cannot fit in one transaction
 * (Convex caps reads/writes per transaction, see platform:purgeAllData).
 */
export const deleteTenantChunkInternal = aggregateInternalMutation({
  args: { tenantId: v.id("tenants"), limit: v.number() },
  handler: async (ctx, args): Promise<{ deleted: number }> => {
    let deleted = 0;
    const perTable = Math.max(1, Math.floor(args.limit / (TENANT_TABLES.length + 1)));

    // 1. Tenant-scoped application tables (+ their storage files).
    for (const { table } of TENANT_TABLES) {
      const rows = await tenantRows(ctx, table, args.tenantId, perTable);
      for (const row of rows) {
        await ctx.db.delete(row._id);
        const storageId = storageIdFor(row);
        if (storageId) {
          await deleteStorageIfUnreferenced(ctx, storageId);
        }
        deleted++;
      }
    }

    // 2. Per-tenant counters (`${tenantId}:bill_number`, …), selected using
    //    the key prefix so this chunk never scans other tenants' counters.
    const prefix = `${args.tenantId}:`;
    const mine = await ctx.db.query("counters")
      .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}\uffff`))
      .take(perTable);
    for (const row of mine) {
      await ctx.db.delete(row._id);
      deleted++;
    }

    // 3. Tenant users + their auth bookkeeping. Platform admins are NEVER
    //    deleted here — a platform admin "operating as" this tenant carries
    //    this tenantId on their row; finalizeTenantDeleteInternal clears it.
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      // Exclude platform-admin workspace contexts before pagination. Filtering
      // after `take` can repeatedly select the same platform-admin row and
      // starve actual tenant users from every deletion chunk.
      .filter((q) => q.neq(q.field("role"), ROLES.PLATFORM_ADMIN))
      .take(perTable);
    for (const user of users) {
      // Drain one bounded auth-child page per user and leave that user row in
      // place until the next deletion transaction confirms all children are
      // gone. Repeated chunks make progress without collecting unbounded auth
      // history or deleting a user while credentials/sessions still exist.
      const sessions = await ctx.db
        .query("authSessions")
        .withIndex("userId", (q) => q.eq("userId", user._id))
        .take(1);
      for (const session of sessions) {
        const tokens = await ctx.db
          .query("authRefreshTokens")
          .withIndex("sessionId", (q) => q.eq("sessionId", session._id))
          .take(USER_AUTH_CHILD_PAGE_SIZE + 1);
        for (const token of tokens.slice(0, USER_AUTH_CHILD_PAGE_SIZE)) {
          await ctx.db.delete(token._id);
          deleted++;
        }
        if (tokens.length <= USER_AUTH_CHILD_PAGE_SIZE) {
          await ctx.db.delete(session._id);
          deleted++;
        }
      }
      if (sessions.length) continue;

      const accounts = await ctx.db
        .query("authAccounts")
        .withIndex("userIdAndProvider", (q) => q.eq("userId", user._id))
        .take(1);
      for (const account of accounts) {
        const codes = await ctx.db
          .query("authVerificationCodes")
          .withIndex("accountId", (q) => q.eq("accountId", account._id))
          .take(USER_AUTH_CHILD_PAGE_SIZE + 1);
        for (const code of codes.slice(0, USER_AUTH_CHILD_PAGE_SIZE)) {
          await ctx.db.delete(code._id);
          deleted++;
        }
        if (codes.length <= USER_AUTH_CHILD_PAGE_SIZE) {
          await ctx.db.delete(account._id);
          deleted++;
        }
      }
      if (accounts.length) continue;

      await ctx.db.delete(user._id);
      deleted++;
    }

    return { deleted };
  },
});

/**
 * Final step of deleteTenant: drop the tenant row itself and clear any
 * platform admin's active-workspace context that still points at it.
 */
export const finalizeTenantDeleteInternal = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args): Promise<{ tenantDeleted: boolean; complete: boolean }> => {
    // Detach platform-admin workspace contexts in bounded, resumable pages.
    // Tenant deletion can span many data chunks, so finalization must not turn
    // into an unbounded global-user read/write transaction.
    const holders = await ctx.db.query("users")
      .withIndex("by_tenant_role", (q) =>
        q.eq("tenantId", args.tenantId).eq("role", ROLES.PLATFORM_ADMIN),
      )
      .take(PLATFORM_CONTEXTS_PER_FINALIZE + 1);
    for (const holder of holders.slice(0, PLATFORM_CONTEXTS_PER_FINALIZE)) {
      await ctx.db.patch(holder._id, { tenantId: undefined });
    }
    if (holders.length > PLATFORM_CONTEXTS_PER_FINALIZE) {
      return { tenantDeleted: false, complete: false };
    }
    const tenant = await ctx.db.get(args.tenantId);
    if (tenant) {
      await ctx.db.delete(args.tenantId);
      return { tenantDeleted: true, complete: true };
    }
    return { tenantDeleted: false, complete: true };
  },
});

// ── Actions ──────────────────────────────────────────────────────────────────

/**
 * Permanently delete a tenant and ALL its data: settings, clients, bills,
 * payments, readings, switches, TV cables, cabinets, tasks, expenses,
 * uploads (incl. stored files), events, counters — and every staff/customer
 * account with its sign-in credentials and sessions. Archived rows are
 * deleted too; there is no trash. IRREVERSIBLE.
 *
 * SECURITY: platform-admin-only (role checked against the live user row).
 * Each invocation deletes at most DELETE_CHUNKS_PER_ACTION bounded chunks.
 * Call again while `complete` is false; interruption leaves the tenant row
 * in place so an authorized platform admin can resume safely.
 */
export const deleteTenant = action({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const caller = (await ctx.runQuery(api.users.meInternal, { userId })) as
      | { role?: string; mustChangePassword?: boolean }
      | null;
    if (!caller || caller.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: platform admins only");
    }
    assertPasswordReady(caller);
    const tenant = (await ctx.runQuery(api.tenantAdmin.getTenantInternal, {
      tenantId: args.tenantId,
    })) as { name: string; deletionStartedAt?: number } | null;
    if (!tenant) throw new Error("Tenant not found");

    // This is idempotent and runs before the first deletion chunk, ensuring
    // tenant members cannot create rows behind the cleanup cursor.
    await ctx.runMutation(api.tenantAdmin.beginTenantDeletionInternal, {
      tenantId: args.tenantId,
      actorId: userId,
    });

    let rounds = 0;
    let deletedTotal = 0;
    for (let i = 0; i < DELETE_CHUNKS_PER_ACTION; i++) {
      const chunk = (await ctx.runMutation(api.tenantAdmin.deleteTenantChunkInternal, {
        tenantId: args.tenantId,
        limit: 500,
      })) as { deleted: number };
      rounds++;
      deletedTotal += chunk.deleted;
      if (chunk.deleted === 0) {
        const final = (await ctx.runMutation(api.tenantAdmin.finalizeTenantDeleteInternal, {
          tenantId: args.tenantId,
        })) as { tenantDeleted: boolean; complete: boolean };
        if (!final.complete) {
          return { name: tenant.name, rounds, deletedTotal, complete: false };
        }
        if (!final.tenantDeleted) throw new Error("Tenant not found");
        return { name: tenant.name, rounds, deletedTotal, complete: true };
      }
    }
    return { name: tenant.name, rounds, deletedTotal, complete: false };
  },
});
