/**
 * Platform-configurable background-job schedules. Convex cron definitions are
 * static, so one cheap per-minute dispatcher reads this tiny table (≤3 rows)
 * and starts whichever jobs are due according to the configured interval.
 */
import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { ROLES } from "./schema";
import {
  isDue,
  isValidInterval,
  resolveSchedules,
  SCHEDULED_JOB_KEYS,
} from "../lib/job-schedules";

async function requirePlatformAdmin(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Not authenticated");
  const user = await ctx.db.get(userId);
  if (!user || user.role !== ROLES.PLATFORM_ADMIN) {
    throw new Error("Forbidden: platform admins only");
  }
  return user;
}

/** Effective schedules; null for everyone except platform admins. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user || user.role !== ROLES.PLATFORM_ADMIN) return null;
    const rows = await ctx.db.query("jobSchedules").take(20);
    return resolveSchedules(rows);
  },
});

export const set = mutation({
  args: {
    key: v.string(),
    intervalMinutes: v.number(),
    enabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requirePlatformAdmin(ctx);
    if (!(SCHEDULED_JOB_KEYS as string[]).includes(args.key)) {
      throw new Error("Unknown job");
    }
    if (!isValidInterval(args.intervalMinutes)) {
      throw new Error("Interval must be a whole number of minutes between 1 and 1440");
    }
    const existing = await ctx.db
      .query("jobSchedules")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        intervalMinutes: args.intervalMinutes,
        enabled: args.enabled,
      });
    } else {
      await ctx.db.insert("jobSchedules", {
        key: args.key,
        intervalMinutes: args.intervalMinutes,
        enabled: args.enabled,
      });
    }
  },
});

/** Per-minute dispatcher: start every job whose configured interval elapsed. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const rows = await ctx.db.query("jobSchedules").take(20);
    const started: string[] = [];
    for (const s of resolveSchedules(rows)) {
      if (!isDue(s, now)) continue;
      const row = rows.find((r) => r.key === s.key);
      if (row) await ctx.db.patch(row._id, { lastRunAt: now });
      else {
        await ctx.db.insert("jobSchedules", {
          key: s.key,
          intervalMinutes: s.intervalMinutes,
          enabled: s.enabled,
          lastRunAt: now,
        });
      }
      if (s.key === "aiMeterReading") {
        await ctx.scheduler.runAfter(0, internal.aiReading.processOneUpload, {});
      } else if (s.key === "whatsappRecovery") {
        await ctx.scheduler.runAfter(0, internal.whatsapp.retryPendingSweep, {});
      } else if (s.key === "jobLogPrune") {
        await ctx.scheduler.runAfter(0, internal.jobLogs.pruneOld, {});
      }
      started.push(s.key);
    }
    return { started };
  },
});
