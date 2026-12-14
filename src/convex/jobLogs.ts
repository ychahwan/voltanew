/**
 * Background-job telemetry: cron status, logs, purge.
 *
 * Convex doesn't expose cron internals (`_cron_jobs` / `_scheduled_functions`)
 * to app code, so workers append one `jobLogs` row per run and this module
 * turns those rows into the admin-facing Cron Jobs page: live queue counts
 * from `uploads`, health/stats from `jobLogs`, per-log delete, clear-job,
 * and purge-all. Admin-only.
 */
import { v } from "convex/values";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { ROLES } from "./schema";
import { assertTenantActive } from "./roles";
import type { Doc } from "./_generated/dataModel";
import {
  computeJobStats,
  jobHealth,
  MAX_AGE_DAYS,
  RETAIN_PER_JOB,
  type JobHealth,
  type JobLogLevel,
} from "../lib/job-status";

/** Registered background jobs shown on the Cron Jobs page. */
export const KNOWN_JOBS = [
  { id: "aiMeterReading", schedule: "configurable (default every 10 minutes)" },
] as const;

export type JobId = (typeof KNOWN_JOBS)[number]["id"];
const MAX_LOG_DELETE_BATCH = 4_000;
const JOB_STATUS_LOG_LIMIT = RETAIN_PER_JOB * KNOWN_JOBS.length;

async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Not authenticated");
  const user = await ctx.db.get(userId);
  if (!user) throw new Error("Not authenticated");
  if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
    throw new Error("Forbidden: admins only");
  }
  if (user.role === ROLES.TENANT_ADMIN && !user.tenantId) {
    throw new Error("No tenant assigned");
  }
  await assertTenantActive(ctx, user);
  return user;
}

/**
 * All registered jobs with live status for the current admin's tenant
 * (plus tenant-less heartbeats), and the recent log rows.
 */
export const jobStatus = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireAdmin(ctx);
    const now = Date.now();

    // Global (tenant-less) heartbeat rows + this tenant's run rows. When the
    // admin has no tenant (platform admin), the two sets are the same — fetch
    // once to avoid double-counting.
    const globalLogs = await ctx.db
      .query("jobLogs")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", undefined))
      .order("desc")
      .take(JOB_STATUS_LOG_LIMIT);
    const tenantLogs = user.tenantId
      ? await ctx.db
          .query("jobLogs")
          .withIndex("by_tenant_recent", (q) => q.eq("tenantId", user.tenantId!))
          .order("desc")
          .take(JOB_STATUS_LOG_LIMIT)
      : [];
    const all = [...globalLogs, ...tenantLogs].sort((a, b) => b.createdAt - a.createdAt);

    const jobs = await Promise.all(
      KNOWN_JOBS.map(async (j) => {
        const rows = all.filter((l) => l.job === j.id);
        const stats = computeJobStats(rows);
        const health: JobHealth = jobHealth(stats, now);
        return { ...j, ...stats, health };
      }),
    );

    return {
      now,
      jobs,
      logs: all.slice(0, 200).map((l) => ({
        _id: l._id,
        job: l.job,
        level: l.level,
        // Tenant admins can see the global heartbeat for liveness, but must
        // not receive data that may have been attached to a global failure
        // (for example an upload ID when its tenant record is missing).
        message:
          user.role !== ROLES.PLATFORM_ADMIN && l.tenantId === undefined
            ? "Background worker heartbeat"
            : l.message,
        detail:
          user.role !== ROLES.PLATFORM_ADMIN && l.tenantId === undefined
            ? undefined
            : l.detail,
        durationMs: l.durationMs,
        uploadId:
          user.role !== ROLES.PLATFORM_ADMIN && l.tenantId === undefined
            ? undefined
            : l.uploadId,
        canDelete:
          user.role === ROLES.PLATFORM_ADMIN || l.tenantId === user.tenantId,
        createdAt: l.createdAt,
      })),
    };
  },
});

/** Delete a single log entry. */
export const deleteLog = mutation({
  args: { id: v.id("jobLogs") },
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    const log = await ctx.db.get(args.id);
    if (!log) return;
    if (user.role !== ROLES.PLATFORM_ADMIN && log.tenantId !== user.tenantId) {
      throw new Error("Forbidden: log not in your tenant");
    }
    await ctx.db.delete(args.id);
  },
});

/** Clear one job within the admin's scope (platform admins have global scope). */
export const clearJob = mutation({
  args: { job: v.literal("aiMeterReading") },
  handler: async (ctx, args) => {
    const user = await requireAdmin(ctx);
    return await clearJobLogs(ctx, args.job, user);
  },
});

/** Purge registered jobs within the admin's authorized scope. */
export const purgeAll = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireAdmin(ctx);
    let removed = 0;
    let hasMore = false;
    for (const job of KNOWN_JOBS.map((j) => j.id)) {
      const result = await clearJobLogs(
        ctx,
        job,
        user,
        Math.floor(MAX_LOG_DELETE_BATCH / KNOWN_JOBS.length),
      );
      removed += result.removed;
      hasMore ||= result.hasMore;
    }
    return { removed, hasMore };
  },
});

/**
 * Select by tenant for tenant admins, or by job for platform admins, respecting
 * a per-mutation document budget so a huge backlog can't exceed mutation limits (the page
 * keeps pressing the button).
 */
async function clearJobLogs(
  ctx: MutationCtx,
  job: JobId,
  user: Doc<"users">,
  budget = MAX_LOG_DELETE_BATCH,
): Promise<{ removed: number; hasMore: boolean }> {
  const selected =
    user.role === ROLES.PLATFORM_ADMIN
      ? await ctx.db
          .query("jobLogs")
          .withIndex("by_job", (q) => q.eq("job", job))
          .order("asc")
          .take(budget + 1)
      : await ctx.db
          .query("jobLogs")
          .withIndex("by_tenant_and_job", (q) =>
            q.eq("tenantId", user.tenantId!).eq("job", job),
          )
          .order("asc")
          .take(budget + 1);
  const hasMore = selected.length > budget;
  let removed = 0;
  for (const row of selected.slice(0, budget)) {
    await ctx.db.delete(row._id);
    removed++;
  }
  return { removed, hasMore };
}

/**
 * Housekeeping: run by its own hourly cron (not by the upload worker).
 * Reads only rows past the age cutoff (createdAt-bounded) plus the oldest
 * rows beyond the newest RETAIN_PER_JOB, in bounded batches.
 */
export const pruneOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const cutoff = now - MAX_AGE_DAYS * 86_400_000;
    const expired = await ctx.db
      .query("jobLogs")
      .withIndex("by_job_and_createdAt", (q) => q.eq("job", "aiMeterReading").lt("createdAt", cutoff))
      .take(500);
    let deleted = 0;
    for (const row of expired) {
      await ctx.db.delete(row._id);
      deleted++;
    }
    // Count cap: only look at the oldest slice beyond the retained newest rows.
    const newest = await ctx.db
      .query("jobLogs")
      .withIndex("by_job_and_createdAt", (q) => q.eq("job", "aiMeterReading"))
      .order("desc")
      .take(RETAIN_PER_JOB + 1);
    if (newest.length > RETAIN_PER_JOB) {
      const boundary = newest[RETAIN_PER_JOB]!.createdAt;
      const excess = await ctx.db
        .query("jobLogs")
        .withIndex("by_job_and_createdAt", (q) => q.eq("job", "aiMeterReading").lte("createdAt", boundary))
        .take(500);
      for (const row of excess) {
        await ctx.db.delete(row._id);
        deleted++;
      }
    }
    return { deleted };
  },
});

export type JobLogView = {
  _id: string;
  job: string;
  level: JobLogLevel;
  message: string;
  detail?: string;
  durationMs?: number;
  uploadId?: string;
  createdAt: number;
};
