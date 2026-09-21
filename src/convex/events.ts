import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireTenantId } from "./roles";

/** Recent events for the tenant, newest first. Reactive: subscribers get live updates. */
export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return [];
    const events = await ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(args.limit ?? 25);
    return events;
  },
});
