import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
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
 * Is the caller's own tenant archived? Lightweight status probe for the
 * mobile app's (app)-layout guard: archived-tenant members get a dedicated
 * "workspace archived" screen instead of silent query failures. Returns
 * false for platform admins / tenant-less accounts (never blocked).
 *
 * NOTE: deliberately does NOT call requireTenantId — that now throws for
 * archived-tenant members, which would make this probe unusable.
 */
export const myTenantArchived = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return false;
    const user = await ctx.db.get(userId);
    if (!user?.tenantId || user.role === ROLES.PLATFORM_ADMIN) return false;
    const tenant = await ctx.db.get(user.tenantId);
    return tenant?.archived ?? false;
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

/**
 * Create a new tenant for the authenticated platform-admin onboarding flow.
 * Unlike `createInternal`, this intentionally rejects an existing normalized
 * name instead of returning it: the public action must never attach a newly
 * created admin account to a workspace that was already present.
 */
export const createForAdminInternal = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new Error("Workspace name is required");
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_name", (q) => q.eq("name", name))
      .unique();
    if (existing) throw new Error("A workspace with this name already exists");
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

/**
 * Internal: is this tenant archived? Called from the phonepassword provider's
 * authorize() (action context — no direct db access) to block sign-in for
 * members of archived workspaces. Platform admins are never blocked.
 */
export const isArchivedInternal = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const tenant = await ctx.db.get(args.tenantId);
    return tenant?.archived ?? false;
  },
});
