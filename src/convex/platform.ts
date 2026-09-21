import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { anyApi } from "convex/server";
import {
  createAccount,
  modifyAccountCredentials,
} from "@convex-dev/auth/server";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES } from "./schema";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

// Platform credentials are deployment secrets. There are deliberately no
// source-code defaults: a deployment must fail closed when they are absent.
const PLATFORM_PHONE = process.env.OWNER_PHONE;
const PLATFORM_PASSWORD = process.env.OWNER_PASSWORD;
const LEGACY_PHONE = process.env.OWNER_LEGACY_PHONE;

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
  "tvCables",
  "switches",
  "clients",
  "zoneStaffAssignments",
  "uploads",
  "expenses",
  "expenseCategories",
  "tasks",
  "notifications",
  "analystRuns",
  "events",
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

/**
 * Delete up to (limit / #tables) rows per table, per invocation. Called in a
 * loop by purgeAllData until every table reports 0 deleted.
 */
export const purgeChunkInternal = internalMutation({
  args: { limit: v.number() },
  handler: async (ctx, args): Promise<Record<string, number>> => {
    const perTable = Math.max(1, Math.floor(args.limit / PURGE_TABLES.length));
    const result: Record<string, number> = {};
    for (const table of PURGE_TABLES) {
      const rows = await ctx.db.query(table).take(perTable);
      for (const row of rows) await ctx.db.delete(row._id);
      result[table] = rows.length;
    }
    return result;
  },
});

/** Count rows in a table (purge verification / sanity checks). */
export const countTableInternal = internalQuery({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    const table = args.table as (typeof PURGE_TABLES)[number];
    return { count: (await ctx.db.query(table).collect()).length };
  },
});

/**
 * Total row count per table — quick sanity report after seeding.
 *
 * NOTE: this runs a single-table `.collect()` per invocation, so it must be
 * called once per table (e.g. from demoData:createAll) instead of counting
 * every table in one transaction — that blew through Convex's 32k
 * documents-read-per-transaction limit once the demo DB grew to ~34k docs.
 */
export const statsInternal = internalQuery({
  args: { table: v.string() },
  handler: async (ctx, args) => {
    const table = args.table as (typeof PURGE_TABLES)[number];
    return (await ctx.db.query(table).collect()).length;
  },
});

/**
 * Per-table counts computed in SEPARATE transactions (one query per table),
 * so a large demo database cannot hit the per-transaction document-read
 * limit. Safe replacement for the old all-tables statsInternal query.
 */
export const statsAllTablesInternal = internalMutation({
  args: {},
  handler: async (ctx): Promise<Record<string, number>> => {
    const out: Record<string, number> = {};
    for (const table of PURGE_TABLES) {
      out[table] = (await ctx.runQuery(
        api.platform.statsInternal,
        { table },
      )) as unknown as number;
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
    const leftover: Record<string, number> = {};
    for (const table of PURGE_TABLES) {
      leftover[table] = (
        (await ctx.runQuery(api.platform.countTableInternal, { table })) as {
          count: number;
        }
      ).count;
    }
    return { rounds, leftover };
  },
});
