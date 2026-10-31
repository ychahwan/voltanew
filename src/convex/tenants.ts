import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { assertPasswordReady, requireTenantId } from "./roles";
import { ROLES } from "./schema";
import { audit } from "./events";

const MAX_TENANT_LIST_ROWS = 500;
const TENANT_PAGE_SIZE = 50;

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
    const tenants = await ctx.db.query("tenants")
      .withIndex("by_name")
      .order("asc")
      .take(MAX_TENANT_LIST_ROWS + 1);
    if (tenants.length > MAX_TENANT_LIST_ROWS) {
      throw new Error("Tenant directory exceeds the one-shot limit; use the paginated tenant feed");
    }
    return tenants.map(({ _id, name, createdAt, archived, archivedAt, deletionStartedAt }) => ({
      _id, name, createdAt, archived, archivedAt, deletionStartedAt,
    }));
  },
});

/** Platform-admin tenant directory, loaded in bounded name-ordered pages. */
export const listPage = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    if (user.role !== ROLES.PLATFORM_ADMIN) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db.query("tenants")
      .withIndex("by_name")
      .order("asc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, TENANT_PAGE_SIZE)),
      });
    return {
      ...result,
      page: result.page.map(({ _id, name, createdAt, archived, archivedAt, deletionStartedAt }) => ({
        _id, name, createdAt, archived, archivedAt, deletionStartedAt,
      })),
    };
  },
});

/** Fetch the active workspace label without loading the full platform directory. */
export const getForPlatform = query({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    if (user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: platform admins only");
    }
    const tenant = await ctx.db.get(args.tenantId);
    return tenant ? { _id: tenant._id, name: tenant.name } : null;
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
    return (tenant?.archived ?? false) || tenant?.deletionStartedAt !== undefined;
  },
});

/**
 * The caller's own workspace (id + name) for the header tenant badge.
 * Tenant staff and customers see exactly their own workspace; platform
 * admins and tenant-less accounts get null (the workspace switcher already
 * covers platform admins). Deliberately does NOT call requireTenantId —
 * same rationale as myTenantArchived: an archived-workspace probe must
 * stay answerable instead of throwing.
 */
export const myTenant = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    if (!user?.tenantId || user.role === ROLES.PLATFORM_ADMIN) return null;
    const tenant = await ctx.db.get(user.tenantId);
    if (!tenant) return null;
    return {
      _id: tenant._id,
      name: tenant.name,
      archived: (tenant.archived ?? false) || tenant.deletionStartedAt !== undefined,
    };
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
  args: { name: v.string(), actorId: v.id("users"), adminPhone: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new Error("Workspace name is required");
    const actor = await ctx.db.get(args.actorId);
    if (!actor || actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only platform admins can create tenants");
    }
    assertPasswordReady(actor);
    const existing = await ctx.db
      .query("tenants")
      .withIndex("by_name", (q) => q.eq("name", name))
      .unique();
    if (existing) throw new Error("A workspace with this name already exists");
    const phoneClaim = await ctx.db
      .query("tenants")
      .withIndex("by_provisioning_admin_phone", (q) => q.eq("provisioningAdminPhone", args.adminPhone))
      .unique();
    if (phoneClaim) {
      throw new Error("Tenant setup for this administrator phone is already in progress or requires inspection");
    }
    const tenantId = await ctx.db.insert("tenants", {
      name,
      createdAt: Date.now(),
      provisioningAdminPhone: args.adminPhone,
      provisioningActorId: actor._id,
      provisioningStartedAt: Date.now(),
    });
    await audit(ctx, {
      tenantId,
      type: "tenant.created",
      entity: "tenants",
      entityId: tenantId,
      actorId: actor._id,
      summary: "Workspace created by platform administrator",
    });
    return tenantId;
  },
});

/** Clear the temporary administrator-phone claim after all onboarding stages succeed. */
export const completeAdminProvisioningInternal = internalMutation({
  args: { tenantId: v.id("tenants"), actorId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorId);
    const tenant = await ctx.db.get(args.tenantId);
    if (!actor || actor.role !== ROLES.PLATFORM_ADMIN || !tenant ||
      tenant.provisioningActorId !== actor._id || !tenant.provisioningAdminPhone) {
      throw new Error("Tenant provisioning claim is unavailable");
    }
    await ctx.db.patch(tenant._id, {
      provisioningAdminPhone: undefined,
      provisioningActorId: undefined,
      provisioningStartedAt: undefined,
    });
    return null;
  },
});

/** Internal: list tenants (bootstrap/admin actions run via CLI or server). */
export const listInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const tenants = await ctx.db.query("tenants").take(MAX_TENANT_LIST_ROWS + 1);
    if (tenants.length > MAX_TENANT_LIST_ROWS) {
      throw new Error("Internal tenant directory exceeds the one-shot limit; use a paginated workflow");
    }
    return tenants;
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
    return (tenant?.archived ?? false) || tenant?.deletionStartedAt !== undefined;
  },
});
