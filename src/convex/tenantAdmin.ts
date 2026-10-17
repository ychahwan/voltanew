import { v } from "convex/values";
import { anyApi } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { ROLES } from "./schema";
import { assertPasswordReady } from "./roles";
import { deleteStorageIfUnreferenced } from "./storageReferences";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

/**
 * Untyped db handle for dynamic-table queries: TENANT_TABLES is a runtime
 * list spanning many tables (plus auth tables not in our schema file), and
 * the generated GenericSchema types can't typecheck `query(var)` or their
 * index names. Same escape hatch as anyApi in demo.ts / demoData.ts.
 */
const dbAny = (ctx: { db: unknown }) => ctx.db as any;

// ── Tenant-scoped tables ─────────────────────────────────────────────────────

/**
 * Every tenant-scoped table with the index that targets its tenantId. Child /
 * audit tables come first for readability; order is not semantically required
 * because Convex has no foreign keys. Excluded on purpose:
 * - "users": handled separately (platform admins operating as this tenant
 *   must NOT be deleted — only their active-tenant context is cleared).
 * - "counters": no tenantId field; keyed as `${tenantId}:bill_number` and
 *   cleaned by prefix scan in the chunk mutation.
 */
export const TENANT_TABLES = [
  { table: "payments", index: "by_tenant_status" },
  { table: "readings", index: "by_tenant_period" },
  { table: "messageLog", index: "by_tenant" },
  // No tenant index: notifications are indexed by recipient. Full-scan +
  // filter is the only option; the take() bound keeps chunks bounded.
  { table: "notifications", index: null },
  { table: "analystRuns", index: "by_tenant_recent" },
  { table: "expenses", index: "by_tenant" },
  { table: "expenseCategories", index: "by_tenant" },
  { table: "tasks", index: "by_tenant" },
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
  { table: "cabinets", index: "by_tenant" },
  { table: "jobLogs", index: "by_tenant_recent" },
  { table: "settings", index: "by_tenant" },
] as const;

/** Optional _storage references to clean up as rows are deleted. */
const STORAGE_FIELDS: Record<string, string> = {
  uploads: "storageId",
  expenses: "attachmentId",
  tasks: "imageStorageId",
  cabinets: "photoStorageId",
};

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

    const counts: Record<string, number> = {};
    const db = dbAny(ctx);
    for (const { table, index } of TENANT_TABLES) {
      const q = db.query(table);
      const rows = index
        ? await q.withIndex(index, (iq: any) => iq.eq("tenantId", args.tenantId)).collect()
        : await q.filter((f: any) => f.eq(f.field("tenantId"), args.tenantId)).collect();
      counts[table] = rows.length;
    }
    // Staff/customer accounts of this tenant. Platform admins operating as
    // this tenant are not tenant data — don't count them.
    const tenantUsers = await db
      .query("users")
      .withIndex("by_tenant", (q: any) => q.eq("tenantId", args.tenantId))
      .collect();
    counts.users = tenantUsers.filter(
      (u: { role?: string }) => u.role !== ROLES.PLATFORM_ADMIN,
    ).length;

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
    await ctx.db.patch(
      args.tenantId,
      args.archived
        ? { archived: true, archivedAt: Date.now() }
        : // patching undefined removes the field entirely.
          { archived: false, archivedAt: undefined },
    );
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
 * Delete ONE chunk (up to `limit` rows total) of a tenant's data:
 * tenant-scoped tables, prefixed counters, then tenant users together with
 * their auth accounts/sessions/tokens. Called in a loop by deleteTenant until
 * it reports 0 deleted — a large tenant cannot fit in one transaction
 * (Convex caps reads/writes per transaction, see platform:purgeAllData).
 */
export const deleteTenantChunkInternal = internalMutation({
  args: { tenantId: v.id("tenants"), limit: v.number() },
  handler: async (ctx, args): Promise<{ deleted: number }> => {
    let deleted = 0;
    const db = dbAny(ctx);
    const perTable = Math.max(1, Math.floor(args.limit / (TENANT_TABLES.length + 1)));

    // 1. Tenant-scoped application tables (+ their storage files).
    for (const { table, index } of TENANT_TABLES) {
      const q = db.query(table);
      const rows = index
        ? await q.withIndex(index, (iq: any) => iq.eq("tenantId", args.tenantId)).take(perTable)
        : await q
            .filter((f: any) => f.eq(f.field("tenantId"), args.tenantId))
            .take(perTable);
      const storageField = STORAGE_FIELDS[table];
      for (const row of rows) {
        await ctx.db.delete(row._id);
        if (storageField && row[storageField]) {
          await deleteStorageIfUnreferenced(ctx, row[storageField]);
        }
        deleted++;
      }
    }

    // 2. Per-tenant counters (`${tenantId}:bill_number`, …). Tiny table — one
    //    scan per chunk is fine.
    const allCounters = await db.query("counters").collect();
    const mine = allCounters
      .filter((c: { key: string }) => c.key.startsWith(`${args.tenantId}:`))
      .slice(0, perTable);
    for (const row of mine) {
      await ctx.db.delete(row._id);
      deleted++;
    }

    // 3. Tenant users + their auth bookkeeping. Platform admins are NEVER
    //    deleted here — a platform admin "operating as" this tenant carries
    //    this tenantId on their row; finalizeTenantDeleteInternal clears it.
    const users = await db
      .query("users")
      .withIndex("by_tenant", (q: any) => q.eq("tenantId", args.tenantId))
      // Exclude platform-admin workspace contexts before pagination. Filtering
      // after `take` can repeatedly select the same platform-admin row and
      // starve actual tenant users from every deletion chunk.
      .filter((q: any) => q.neq(q.field("role"), ROLES.PLATFORM_ADMIN))
      .take(perTable);
    for (const user of users) {
      // Sessions → refresh tokens → session rows.
      const sessions = await db
        .query("authSessions")
        .withIndex("userId", (q: any) => q.eq("userId", user._id))
        .collect();
      for (const session of sessions) {
        const tokens = await db
          .query("authRefreshTokens")
          .withIndex("sessionId", (q: any) => q.eq("sessionId", session._id))
          .collect();
        for (const token of tokens) await ctx.db.delete(token._id);
        await ctx.db.delete(session._id);
        deleted++;
      }
      // Accounts → verification codes → account rows.
      const accounts = await db
        .query("authAccounts")
        .withIndex("userIdAndProvider", (q: any) => q.eq("userId", user._id))
        .collect();
      for (const account of accounts) {
        const codes = await db
          .query("authVerificationCodes")
          .withIndex("accountId", (q: any) => q.eq("accountId", account._id))
          .collect();
        for (const code of codes) await ctx.db.delete(code._id);
        await ctx.db.delete(account._id);
        deleted++;
      }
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
  handler: async (ctx, args) => {
    // Anyone (only platform admins can) still operating as this tenant
    // returns to platform-overview mode.
    const holders = await dbAny(ctx)
      .query("users")
      .withIndex("by_tenant", (q: any) => q.eq("tenantId", args.tenantId))
      .collect();
    for (const holder of holders) {
      if (holder.role === ROLES.PLATFORM_ADMIN) {
        await ctx.db.patch(holder._id, { tenantId: undefined });
      }
    }
    const tenant = await ctx.db.get(args.tenantId);
    if (tenant) {
      await ctx.db.delete(args.tenantId);
      return { tenantDeleted: true };
    }
    return { tenantDeleted: false };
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
 * Chunked like platform:purgeAllData so a large tenant survives the
 * per-transaction limits.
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
    })) as { name: string } | null;
    if (!tenant) throw new Error("Tenant not found");

    let rounds = 0;
    let deletedTotal = 0;
    for (let i = 0; i < 10_000; i++) {
      const chunk = (await ctx.runMutation(api.tenantAdmin.deleteTenantChunkInternal, {
        tenantId: args.tenantId,
        limit: 500,
      })) as { deleted: number };
      rounds++;
      deletedTotal += chunk.deleted;
      if (chunk.deleted === 0) break;
    }
    const final = (await ctx.runMutation(api.tenantAdmin.finalizeTenantDeleteInternal, {
      tenantId: args.tenantId,
    })) as { tenantDeleted: boolean };
    if (!final.tenantDeleted) {
      throw new Error("Tenant not found");
    }
    return { name: tenant.name, rounds, deletedTotal };
  },
});
