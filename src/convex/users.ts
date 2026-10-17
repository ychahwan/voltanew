import { v } from "convex/values";
import { query, mutation, action, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { anyApi } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  createAccount,
  modifyAccountCredentials,
  retrieveAccount,
} from "@convex-dev/auth/server";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES, roleValidator, type Role } from "./schema";
import { assertPasswordReady, assertTenantActive } from "./roles";
import { audit } from "./events";
import type { Doc, Id } from "./_generated/dataModel";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;

// ── Queries ──────────────────────────────────────────────────────────────────

/** Lightweight role probe for actions (demo seeding guard). */
export const currentUserRole = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    return user && !user.mustChangePassword ? user.role ?? null : null;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    return await ctx.db.get(userId);
  },
});

/** Internal: called from server actions with an explicit userId. */
export const meInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.userId);
  },
});

export const list = query({
  args: {
    /** Platform admins only: scope the list to one tenant (omit = all tenants). */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const caller = await ctx.db.get(userId);
    if (!caller || (caller.role !== ROLES.TENANT_ADMIN && caller.role !== ROLES.PLATFORM_ADMIN)) {
      throw new Error("Forbidden: admins only");
    }
    await assertTenantActive(ctx, caller);
    if (caller.role === ROLES.PLATFORM_ADMIN) {
      // Follow the ACTIVE WORKSPACE: while operating as a tenant (tenantId on
      // the admin row, set by the header switcher) list only that tenant's
      // users; in platform-overview mode list everyone. An explicit tenantId
      // arg wins over both.
      const scope: Id<"tenants"> | null =
        args.tenantId ?? caller.tenantId ?? null;
      const scoped = scope
        ? await ctx.db.query("users")
            .withIndex("by_tenant", (q) => q.eq("tenantId", scope))
            .collect()
        : await ctx.db.query("users")
            .withIndex("phone", (q) => q.gte("phone", ""))
            .collect();
      return scoped.map((u) => ({
        _id: u._id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        role: u.role,
        mustChangePassword: u.mustChangePassword ?? false,
        tenantId: u.tenantId ?? null,
      }));
    }
    const tenantId = caller.tenantId;
    if (!tenantId) return [];
    const users = await ctx.db
      .query("users")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    return users
      // Platform-admin accounts are invisible outside the platform console:
      // an admin operating a workspace (their row carries that tenantId) must
      // never surface in a tenant's directory or role filters.
      .filter((u) => u.role !== ROLES.PLATFORM_ADMIN)
      .map((u) => ({
        _id: u._id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        role: u.role,
        mustChangePassword: u.mustChangePassword ?? false,
        tenantId: u.tenantId ?? null,
      }));
  },
});

/** Internal: credential lookup for server actions (never expose to clients —
 *  it returns the full user row and would otherwise be an enumeration oracle). */
export const byPhone = internalQuery({
  args: { phone: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("users")
      .withIndex("phone", (q) => q.eq("phone", args.phone))
      .first();
  },
});

/** Internal: fetch a user for an admin action (authz happens in the action). */
export const getUserForAdmin = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const target = await ctx.db.get(args.userId);
    if (!target) return null;
    // Authorization (caller role/tenant) is enforced in the calling action.
    return {
      _id: target._id,
      phone: target.phone,
      role: target.role,
      tenantId: target.tenantId,
    };
  },
});

export const myPermissions = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      return { canManageClients: false, canManageSettings: false };
    }
    const user = await ctx.db.get(userId);
    if (!user || user.mustChangePassword) return { canManageClients: false, canManageSettings: false };
    return {
      canManageClients:
        user.role === ROLES.TENANT_ADMIN ||
        user.role === ROLES.OFFICE_OPERATOR ||
        user.role === ROLES.PLATFORM_ADMIN,
      canManageSettings:
        user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN,
    };
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

/** Internal: set/clear the forced password-change flag (from admin actions). */
export const markMustChangePassword = internalMutation({
  args: { userId: v.id("users"), value: v.boolean() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.userId, { mustChangePassword: args.value });
  },
});

export const updateProfile = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    assertPasswordReady(user);
    await ctx.db.patch(userId, { name: args.name.trim() });
  },
});

/** Internal: patch user fields (bootstrap actions run via CLI). */
export const patchUserInternal = internalMutation({
  args: {
    userId: v.id("users"),
    phone: v.optional(v.string()),
    name: v.optional(v.string()),
    role: v.optional(roleValidator),
    /** Explicitly clears the user's tenant (platform admin has none). */
    clearTenant: v.optional(v.boolean()),
    mustChangePassword: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const patch: {
      phone?: string;
      name?: string;
      role?: Role;
      tenantId?: never;
      mustChangePassword?: boolean;
    } = {};
    if (args.phone !== undefined) patch.phone = args.phone;
    if (args.name !== undefined) patch.name = args.name;
    if (args.role !== undefined) patch.role = args.role;
    if (args.clearTenant) patch.tenantId = undefined;
    if (args.mustChangePassword !== undefined) {
      patch.mustChangePassword = args.mustChangePassword;
    }
    await ctx.db.patch(args.userId, patch);
  },
});

/** First-ever user claims platform admin. */
export const bootstrapAdmin = mutation({
  args: { name: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const meUser = await ctx.db.get(userId);
    if (!meUser) throw new Error("Not authenticated");
    assertPasswordReady(meUser);
    if (meUser.role) return meUser._id;

    // SECURITY: the "admin already exists" check must see EVERY user. Scanning
    // the email index misses phone-only accounts (docs with email undefined sit
    // before "" in index order and fail the gte predicate) — and every account
    // in this app is phone-only — so the old check saw an empty list and let
    // any role-less account claim platform admin long after bootstrap.
    const users = await ctx.db.query("users").collect();
    if (users.some((u) => u.role)) {
      throw new Error("An admin already exists — ask them to create your account");
    }
    await ctx.db.patch(userId, {
      role: ROLES.PLATFORM_ADMIN,
      ...(args.name ? { name: args.name.trim() } : {}),
    });
    return userId;
  },
});

// ── Actions (createAccount needs an action context) ─────────────────────────

async function requireCaller(
  ctx: ActionCtx,
): Promise<{ userId: Id<"users">; user: Doc<"users"> } | null> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;
  // Note: internal functions are called via the untyped anyApi refs — the
  // generated api barrel would create circular type inference (see file top).
  const user = await ctx.runQuery(api.users.meInternal, { userId });
  if (!user) return null;
  assertPasswordReady(user);
  return { userId, user };
}

/** Action contexts have no db handle; resolve tenant state through an internal query. */
async function requireActiveTenantForAdminAction(
  ctx: ActionCtx,
  tenantId: Id<"tenants">,
): Promise<void> {
  const tenant = await ctx.runQuery(api.tenantAdmin.getTenantInternal, { tenantId });
  if (!tenant) throw new Error("Tenant not found");
  if (tenant.archived) {
    throw new Error("This workspace has been archived by the platform administrator. Access is disabled.");
  }
}

/**
 * Platform admin only: set the ACTIVE TENANT context. The tenant is stored on
 * the admin's user row, so every existing backend function that resolves the
 * tenant from user.tenantId now operates on that tenant's data — Overview,
 * Cabinets, Clients, Bills, Settings, Tasks, and so on. Pass null to exit
 * back to the tenant-less platform view.
 */
export const setActiveTenant = action({
  args: { tenantId: v.union(v.id("tenants"), v.null()) },
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx);
    if (!caller) throw new Error("Not authenticated");
    if (caller.user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Only platform admins can switch tenants");
    }
    await ctx.runMutation(api.users.setActiveTenantInternal, {
      userId: caller.userId,
      tenantId: args.tenantId ?? undefined,
    });
    return { activeTenantId: args.tenantId ?? null };
  },
});

/** Internal: validate + store the active tenant, and audit the switch. */
export const setActiveTenantInternal = internalMutation({
  args: {
    userId: v.id("users"),
    /** Omit (undefined) to clear the active tenant. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const admin = await ctx.db.get(args.userId);
    if (!admin || admin.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Only platform admins can switch tenants");
    }
    if (args.tenantId === undefined) {
      await ctx.db.patch(args.userId, { tenantId: undefined });
      return;
    }
    const tenant = await ctx.db.get(args.tenantId);
    if (!tenant) throw new Error("Tenant not found");
    await ctx.db.patch(args.userId, { tenantId: args.tenantId });
    await audit(ctx, {
      tenantId: args.tenantId,
      type: "platform.context_switch",
      entity: "tenants",
      entityId: args.tenantId,
      actorId: args.userId,
      summary: `Platform admin ${admin.name ?? admin.phone} activated this tenant`,
    });
  },
});

/** Platform admin creates a tenant + its tenant-admin account (temp password). */
export const createTenant = action({
  args: {
    name: v.string(),
    adminName: v.string(),
    adminPhone: v.string(),
    adminPassword: v.string(),
  },
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx);
    if (!caller) throw new Error("Not authenticated");
    // Only platform admins create tenants. Tenant admins manage THEIR tenant
    // (users, settings…) but never see or spin up other workspaces.
    if (caller.user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only platform admins can create tenants");
    }
    if (args.adminPassword.length < 8) {
      throw new Error("Password must be at least 8 characters");
    }
    const phone = normalizePhone(args.adminPhone);
    const exists = await ctx.runQuery(api.users.byPhone, { phone });
    if (exists) throw new Error(`An account already exists for ${phone}`);

    const tenantId = await ctx.runMutation(api.tenants.createForAdminInternal, {
      name: args.name,
    });
    const { user: adminUser } = await createAccount(ctx, {
      provider: "phonepassword",
      account: { id: phone, secret: args.adminPassword },
      profile: {
        phone,
        phoneVerificationTime: Date.now(),
        name: args.adminName,
        role: ROLES.TENANT_ADMIN,
        tenantId,
        mustChangePassword: true,
      },
      shouldLinkViaEmail: false,
      shouldLinkViaPhone: true,
    });
    await ctx.runMutation(api.settings.ensure, { tenantId });

    // Platform admins land inside the tenant they just created (context
    // switches to it) — tenant admins stay in their own workspace.
    if (caller.user.role === ROLES.PLATFORM_ADMIN) {
      await ctx.runMutation(api.users.setActiveTenantInternal, {
        userId: caller.userId,
        tenantId,
      });
    }
    return { tenantId: tenantId as string, adminUserId: adminUser._id as string };
  },
});

/** Tenant admin creates a staff/customer account with a temporary password. */
export const createUser = action({
  args: {
    name: v.string(),
    phone: v.string(),
    role: roleValidator,
    tempPassword: v.string(),
    /** Platform admins only: create the user in this tenant. */
    tenantId: v.optional(v.id("tenants")),
  },
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx);
    if (!caller) throw new Error("Not authenticated");
    const trimmedName = args.name.trim();
    if (!trimmedName) throw new Error("Name is required");
    if (
      caller.user.role !== ROLES.TENANT_ADMIN &&
      caller.user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden: only tenant admins can create users");
    }
    // Platform admins have no tenant of their own — they target the tenant
    // selected in the UI (or pass one explicitly).
    let tenantId = caller.user.tenantId ?? null;
    if (caller.user.role === ROLES.PLATFORM_ADMIN && args.tenantId) {
      tenantId = args.tenantId;
    }
    if (!tenantId) throw new Error("No tenant assigned to your account");

    await requireActiveTenantForAdminAction(ctx, tenantId);

    if (args.tempPassword.length < 8) {
      throw new Error("Temporary password must be at least 8 characters");
    }
    if (args.role === ROLES.PLATFORM_ADMIN || args.role === ROLES.TENANT_ADMIN) {
      throw new Error("Use Create tenant to add tenant admins");
    }

    const phone = normalizePhone(args.phone);
    const exists = await ctx.runQuery(api.users.byPhone, { phone });
    if (exists) throw new Error(`An account already exists for ${phone}`);

    const { user: newUser } = await createAccount(ctx, {
      provider: "phonepassword",
      account: { id: phone, secret: args.tempPassword },
      profile: {
        phone,
        phoneVerificationTime: Date.now(),
        name: args.name,
        role: args.role,
        tenantId,
        mustChangePassword: true,
      },
      shouldLinkViaEmail: false,
      shouldLinkViaPhone: true,
    });
    return { userId: newUser._id as string, phone };
  },
});

/** Admin resets a user's password to a new temporary password. */
export const resetPassword = action({
  args: { userId: v.id("users"), tempPassword: v.string() },
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx);
    if (!caller) throw new Error("Not authenticated");
    if (
      caller.user.role !== ROLES.TENANT_ADMIN &&
      caller.user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden");
    }
    if (caller.user.role === ROLES.TENANT_ADMIN) {
      if (!caller.user.tenantId) throw new Error("No tenant assigned to your account");
      await requireActiveTenantForAdminAction(ctx, caller.user.tenantId);
    }
    if (args.tempPassword.length < 8) {
      throw new Error("Temporary password must be at least 8 characters");
    }
    const target = await ctx.runQuery(api.users.getUserForAdmin, {
      userId: args.userId,
    });
    if (!target || !target.phone) throw new Error("User not found or has no phone");
    if (
      target.role === ROLES.PLATFORM_ADMIN &&
      caller.user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Only platform admins can reset another admin's password");
    }
    // Tenant scoping: tenant admins may only reset passwords inside their own
    // workspace — otherwise they could take over another tenant's accounts.
    if (
      caller.user.role !== ROLES.PLATFORM_ADMIN &&
      target.tenantId !== caller.user.tenantId
    ) {
      throw new Error("Forbidden: that user belongs to another tenant");
    }
    await modifyAccountCredentials(ctx, {
      provider: "phonepassword",
      account: { id: target.phone, secret: args.tempPassword },
    });
    await ctx.runMutation(api.users.markMustChangePassword, {
      userId: args.userId,
      value: true,
    });
  },
});

/** User changes their own password (required after temp-password login). */
export const changeMyPassword = action({
  args: { currentPassword: v.string(), newPassword: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const meUser = await ctx.runQuery(api.users.meInternal, { userId });
    if (!meUser?.phone) throw new Error("This account has no phone number");
    if (args.newPassword.length < 8) {
      throw new Error("New password must be at least 8 characters");
    }
    try {
      const account = await retrieveAccount(ctx, {
        provider: "phonepassword",
        account: { id: meUser.phone, secret: args.currentPassword },
      });
      if (!account || account.user._id !== userId) {
        throw new Error("Current password is incorrect");
      }
    } catch {
      throw new Error("Current password is incorrect");
    }
    if (args.newPassword === args.currentPassword) {
      throw new Error("New password must be different from the current password");
    }
    await modifyAccountCredentials(ctx, {
      provider: "phonepassword",
      account: { id: meUser.phone, secret: args.newPassword },
    });
    await ctx.runMutation(api.users.markMustChangePassword, {
      userId,
      value: false,
    });
  },
});
