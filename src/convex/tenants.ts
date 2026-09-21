import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { requireTenantId } from "./roles";
import { ROLES } from "./schema";

/**
 * List tenants for admin UIs. Platform admins see every tenant (they have no
 * tenant of their own and use the header workspace switcher); every other
 * role sees nothing — tenancy is platform-managed, so non-platform-admins
 * never enumerate tenants, not even their own.
 */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireTenantId(ctx);
    if (user.role !== ROLES.PLATFORM_ADMIN) return [];
    return await ctx.db.query("tenants").collect();
  },
});

/**
 * Internal: create a tenant row, idempotent by name (called from
 * users.createTenant and the demo seeder). The workspace switcher keys its
 * options by tenant name, so duplicates are never valid — an interrupted
 * seeding run previously created a second "Dora, Lebanon" and broke the
 * platform-admin e2e. Names are trimmed before comparing.
 */
export const createInternal = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_name", (q) => q.eq("name", name))
      .first();
    if (existing) return existing._id;
    return await ctx.db.insert("tenants", {
      name,
      createdAt: Date.now(),
    });
  },
});

/** Internal: list tenants (bootstrap/admin actions run via CLI or server). */
export const listInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("tenants").collect();
  },
});
