import { v } from "convex/values";
import {
  internalAction,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internalMutation } from "./_generated/server";
import { anyApi } from "convex/server";
import {
  createAccount,
  modifyAccountCredentials,
} from "@convex-dev/auth/server";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES } from "./schema";
import { requireRole, requireUser } from "./roles";
import { deleteStorageIfUnreferenced } from "./storageReferences";
import { removeFinancialAggregatesForPurge } from "./financialAggregates";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

// Platform credentials are deployment secrets. There are deliberately no
// source-code defaults: a deployment must fail closed when they are absent.
const PLATFORM_PHONE = process.env.OWNER_PHONE;
const PLATFORM_PASSWORD = process.env.OWNER_PASSWORD;
const LEGACY_PHONE = process.env.OWNER_LEGACY_PHONE;

/** Platform-wide event logging defaults on until a platform admin changes it. */
export const eventLoggingSettings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    requireRole(user, [ROLES.PLATFORM_ADMIN]);
    const settings = await ctx.db
      .query("platformSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .first();
    return { eventsEnabled: settings?.eventsEnabled ?? true };
  },
});

export const setEventLoggingEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, { enabled }) => {
    const user = await requireUser(ctx);
    requireRole(user, [ROLES.PLATFORM_ADMIN]);
    const settings = await ctx.db
      .query("platformSettings")
      .withIndex("by_key", (q) => q.eq("key", "global"))
      .first();
    const values = { eventsEnabled: enabled, updatedAt: Date.now(), updatedBy: user._id };
    if (settings) await ctx.db.patch(settings._id, values);
    else await ctx.db.insert("platformSettings", { key: "global", ...values });
    return { eventsEnabled: enabled };
  },
});

/**
 * Ensure the platform admin account exists (re-runnable from the CLI).
 *
 * - Creates the account when missing with role=platform_admin and NO tenantId.
 * - If the phone was previously a tenant admin, re-purposes it: sets the
 *   platform_admin role and clears the tenant binding (keeps the user id).
 * - If the account lives under the legacy phone, migrates credentials+row.
 * - Password is (re)set to the configured one on every run.
 *
 * SECURITY: internal-only. This function (re)sets the platform admin's
 * password and can mint a platform-admin account — exposing it as a public
 * action would let ANY caller take over the deployment. Run it from the CLI
 * (`bunx convex run platform:ensurePlatformAdmin '{}'`) or from other server
 * actions; the CLI can invoke internal functions directly.
 *
 * Run: `bunx convex run platform:ensurePlatformAdmin '{}'`
 */
export const ensurePlatformAdmin = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!PLATFORM_PHONE || !PLATFORM_PASSWORD) {
      throw new Error("OWNER_PHONE and OWNER_PASSWORD must be configured before provisioning");
    }
    const phone = normalizePhone(PLATFORM_PHONE);
    const existing = await ctx.runQuery(api.users.byPhone, { phone });

    if (existing) {
      await modifyAccountCredentials(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret: PLATFORM_PASSWORD },
      });
      await ctx.runMutation(api.users.patchUserInternal, {
        userId: existing._id,
        role: ROLES.PLATFORM_ADMIN,
        clearTenant: true,
        mustChangePassword: false,
      });
      return { status: "already-provisioned", phone, userId: existing._id as string };
    }

    // Maybe the admin exists under a legacy phone (typo'd provisioning).
    const legacy = LEGACY_PHONE
      ? await ctx.runQuery(api.users.byPhone, { phone: normalizePhone(LEGACY_PHONE) })
      : null;
    if (legacy) {
      await modifyAccountCredentials(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret: PLATFORM_PASSWORD },
      });
      await ctx.runMutation(api.users.patchUserInternal, {
        userId: legacy._id,
        phone,
        name: "Platform Admin",
        role: ROLES.PLATFORM_ADMIN,
        clearTenant: true,
        mustChangePassword: false,
      });
      return { status: "migrated-legacy", phone, userId: legacy._id as string };
    }

    const { user } = await createAccount(ctx, {
      provider: "phonepassword",
      account: { id: phone, secret: PLATFORM_PASSWORD },
      profile: {
        phone,
        phoneVerificationTime: Date.now(),
        name: "Platform Admin",
        role: ROLES.PLATFORM_ADMIN,
        // Platform admin is tenant-less (no tenantId at all).
        tenantId: undefined,
        mustChangePassword: false, // owner account — never forced to rotate
        email: undefined,
      },
      shouldLinkViaEmail: false,
      shouldLinkViaPhone: true,
    });

    return { status: "created", phone, userId: user._id as string };
  },
});

// ── Full data purge (demo reset) ─────────────────────────────────────────────

/**
 * All tables to wipe. Child/audit tables come first for readability; order is
 * not semantically required because this is a full wipe. Auth bookkeeping is
 * included so no stale sessions/accounts survive the reset (everyone is
 * signed out — expected after a purge).
 */
export const PURGE_TABLES = [
  "payments",
  "readings",
  "bills",
  "billGenerationJobs",
  "tvCables",
  "switches",
  "clients",
  "zoneStaffAssignments",
  "uploads",
  "uploadIntents",
  "expenses",
  "expenseCategories",
  "tasks",
  "taskCompletionPhotos",
  "taskTemplates",
  "messageTemplates",
  "messageLog",
  "reminderRuns",
  "notifications",
  "analystRuns",
  "jobLogs",
  "jobSchedules",
  "events",
  "internalNotes",
  "cabinets",
  "counters",
  "settings",
  "tenants",
  "users",
  "authSessions",
  "authRefreshTokens",
  "authVerificationCodes",
  "authVerifiers",
  "authAccounts",
  "authRateLimits",
] as const;

const MAX_TABLE_COUNT_SAMPLE = 500;

function requirePurgeTable(table: string): (typeof PURGE_TABLES)[number] {
  if (!(PURGE_TABLES as readonly string[]).includes(table)) {
    throw new Error("Unsupported table count request");
  }
  return table as (typeof PURGE_TABLES)[number];
}

/**
 * Delete up to (limit / #tables) rows per table, per invocation. Called in a
 * loop by purgeAllData until every table reports 0 deleted.
 */
// Raw internalMutation (NOT the triggers-wrapped one): a full purge deletes
// payments and bills in independent chunks, so per-row financial-analytics
// triggers would see momentarily inconsistent payment/bill pairs and abort
// the wipe. Financial aggregate contributions are explicitly removed below
// before each source row is deleted, without running cross-record validators.
export const purgeChunkInternal = internalMutation({
  args: { limit: v.number() },
  handler: async (ctx, args): Promise<Record<string, number>> => {
    const perTable = Math.max(1, Math.floor(args.limit / PURGE_TABLES.length));
    const result: Record<string, number> = {};
    for (const table of PURGE_TABLES) {
      const rows = await ctx.db.query(table).take(perTable);
      for (const row of rows) {
        if (table === "payments" || table === "bills" || table === "expenses") {
          await removeFinancialAggregatesForPurge(ctx, table, row._id);
        }
        const storageId =
          "storageId" in row ? row.storageId
            : "attachmentId" in row ? row.attachmentId
              : "imageStorageId" in row ? row.imageStorageId
                : "photoStorageId" in row ? row.photoStorageId
                  : undefined;
        await ctx.db.delete(row._id);
        if (storageId) {
          await deleteStorageIfUnreferenced(ctx, storageId);
        }
      }
      result[table] = rows.length;
    }
    return result;
  },
});

/** Bounded leftover probe used after the destructive purge has finished. */
export const countTableInternal = internalQuery({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    const table = requirePurgeTable(args.table);
    const rows = await ctx.db.query(table).take(1);
    return { hasLeftovers: rows.length > 0 };
  },
});

/**
 * Bounded per-table count for the demo seeder. Counts are exact up to the
 * sample cap; larger tables report a lower bound and `complete: false`.
 */
export const statsInternal = internalQuery({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    const table = requirePurgeTable(args.table);
    const rows = await ctx.db.query(table).take(MAX_TABLE_COUNT_SAMPLE + 1);
    return {
      count: Math.min(rows.length, MAX_TABLE_COUNT_SAMPLE),
      complete: rows.length <= MAX_TABLE_COUNT_SAMPLE,
    };
  },
});

/**
 * Per-table counts computed in SEPARATE transactions (one query per table),
 * so a large demo database cannot hit the per-transaction document-read
 * limit. Safe replacement for the old all-tables statsInternal query.
 */
export const statsAllTablesInternal = internalMutation({
  args: {},
  handler: async (ctx): Promise<Record<string, { count: number; complete: boolean }>> => {
    const out: Record<string, { count: number; complete: boolean }> = {};
    for (const table of PURGE_TABLES) {
      out[table] = (await ctx.runQuery(
        api.platform.statsInternal,
        { table },
      )) as { count: number; complete: boolean };
    }
    return out;
  },
});

/**
 * Wipe ALL application + auth data. SECURITY: internal-only — this deletes
 * every tenant, user and auth row, so it must never be client-callable.
 * CLI-invoked internal actions run without an auth context, which is what
 * this intentionally destructive operation requires.
 *
 * Run: `bunx convex run platform:purgeAllData '{}'`
 */
export const purgeAllData = internalAction({
  args: {
    /** total rows deleted per round (spread across tables) */
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 500;
    let rounds = 0;
    for (let i = 0; i < 10_000; i++) {
      const chunk = (await ctx.runMutation(api.platform.purgeChunkInternal, {
        limit,
      })) as Record<string, number>;
      const total = Object.values(chunk).reduce((s, n) => s + n, 0);
      rounds++;
      if (total === 0) break;
    }
    // Report final leftovers (should be all zeros).
    const leftover: Record<string, boolean> = {};
    for (const table of PURGE_TABLES) {
      leftover[table] = (
        (await ctx.runQuery(api.platform.countTableInternal, { table })) as {
          hasLeftovers: boolean;
        }
      ).hasLeftovers;
    }
    return { rounds, leftover };
  },
});
