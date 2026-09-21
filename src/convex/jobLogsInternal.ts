/**
 * Internal log-append used by background workers (no auth — cron only).
 * Split from jobLogs.ts to keep the public API admin-only.
 */
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

export const appendLog = internalMutation({
  args: {
    job: v.string(),
    level: v.union(
      v.literal("info"),
      v.literal("success"),
      v.literal("warn"),
      v.literal("error"),
    ),
    message: v.string(),
    detail: v.optional(v.string()),
    durationMs: v.optional(v.number()),
    uploadId: v.optional(v.id("uploads")),
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("jobLogs", {
      tenantId: args.tenantId,
      job: args.job,
      level: args.level,
      message: args.message,
      detail: args.detail,
      durationMs: args.durationMs,
      uploadId: args.uploadId,
      createdAt: Date.now(),
    });
  },
});
