import { v } from "convex/values";
import { query, mutation, action, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { anyApi, paginationOptsValidator } from "convex/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  createAccount,
  modifyAccountCredentials,
  retrieveAccount,
} from "@convex-dev/auth/server";
import { internalMutation as aggregateInternalMutation } from "./overviewAggregates";
import { normalizePhone } from "./auth/phonePassword";
import { ROLES, roleValidator, type Role } from "./schema";
import { assertPasswordReady, assertTenantActive, requireTenantId } from "./roles";
import { audit } from "./events";
import type { Doc, Id } from "./_generated/dataModel";
import { LIMITS } from "../lib/limits";

/** Untyped api reference — avoids circular type inference between backend modules. */
const api = anyApi;
const MAX_USER_PAGE_SIZE = 50;
const MAX_EXACT_USER_DIRECTORY_COUNT = 5_000;
const LEGACY_USER_LIST_LIMIT = 1_000;
const MAX_USER_AUTH_ACCOUNTS = 10;
const MAX_USER_SESSIONS_FOR_DELETION = 50;
const MAX_USER_REFRESH_TOKENS_FOR_DELETION = 500;
const MAX_USER_VERIFICATION_CODES = 500;
const MAX_USER_ZONE_ASSIGNMENTS = 100;
const MAX_USER_NOTIFICATIONS = 1_000;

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
  handler: async (ctx): Promise<(Doc<"users"> & { activeWorkspaceUnavailable?: true }) | null> => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    if (user?.role !== ROLES.PLATFORM_ADMIN || !user.tenantId || user.mustChangePassword) {
      return user;
    }
    const tenant = await ctx.db.get(user.tenantId);
    if (!tenant || tenant.deletionStartedAt !== undefined) {
      return { ...user, activeWorkspaceUnavailable: true };
    }
    return user;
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
      if (scope) await requireTenantId(ctx, scope);
      const scoped = scope
        ? await ctx.db.query("users")
            .withIndex("by_tenant", (q) => q.eq("tenantId", scope))
            .take(LEGACY_USER_LIST_LIMIT + 1)
        : await ctx.db.query("users")
            .order("desc")
            .take(LEGACY_USER_LIST_LIMIT + 1);
      if (scoped.length > LEGACY_USER_LIST_LIMIT) {
        throw new Error("User directory exceeds the one-shot limit; use the paginated user feed");
      }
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
      .take(LEGACY_USER_LIST_LIMIT + 1);
    if (users.length > LEGACY_USER_LIST_LIMIT) {
      throw new Error("User directory exceeds the one-shot limit; use the paginated user feed");
    }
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

/** Cursor-paginated user directory; the active workspace is always server-scoped. */
export const listPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    role: v.optional(roleValidator),
    /** Platform admins may explicitly select a tenant; tenant admins cannot. */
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

    // A tenant admin without a tenant is malformed/orphaned, not a platform
    // overview user. Falling through with a null scope would query every user.
    if (caller.role === ROLES.TENANT_ADMIN && !caller.tenantId) {
      throw new Error("No tenant assigned to this account");
    }

    const scope = caller.role === ROLES.TENANT_ADMIN
      ? caller.tenantId
      : args.tenantId ?? caller.tenantId;
    if (scope) await requireTenantId(ctx, scope);
    const pageOptions = {
      ...args.paginationOpts,
      numItems: Math.max(1, Math.min(args.paginationOpts.numItems, MAX_USER_PAGE_SIZE)),
    };
    const needle = args.search?.trim();
    const role = args.role;
    const phone = needle?.replace(/[ ().-]/g, "");
    const emailLike = needle?.includes("@");
    let result;
    if (phone && /^[+]?\d{2,15}$/.test(phone)) {
      const prefix = phone.startsWith("+")
        ? phone
        : phone.startsWith("961") ? `+${phone}` : `+961${phone.replace(/^0+/, "")}`;
      const base = scope
        ? role
          ? ctx.db.query("users").withIndex("by_tenant_role_phone", (q) => q.eq("tenantId", scope).eq("role", role)
              .gte("phone", prefix).lt("phone", `${prefix}${String.fromCharCode(0xffff)}`))
          : ctx.db.query("users").withIndex("by_tenant_phone", (q) => q.eq("tenantId", scope)
              .gte("phone", prefix).lt("phone", `${prefix}${String.fromCharCode(0xffff)}`))
        : role
          ? ctx.db.query("users").withIndex("by_role_phone", (q) => q.eq("role", role)
              .gte("phone", prefix).lt("phone", `${prefix}${String.fromCharCode(0xffff)}`))
          : ctx.db.query("users").withIndex("phone", (q) => q.gte("phone", prefix)
              .lt("phone", `${prefix}${String.fromCharCode(0xffff)}`));
      result = await base.order("desc").paginate(pageOptions);
    } else if (emailLike && needle) {
      const prefix = needle.toLowerCase();
      const base = scope
        ? role
          ? ctx.db.query("users").withIndex("by_tenant_role_email", (q) => q.eq("tenantId", scope).eq("role", role)
              .gte("email", prefix).lt("email", `${prefix}${String.fromCharCode(0xffff)}`))
          : ctx.db.query("users").withIndex("by_tenant_email", (q) => q.eq("tenantId", scope)
              .gte("email", prefix).lt("email", `${prefix}${String.fromCharCode(0xffff)}`))
        : role
          ? ctx.db.query("users").withIndex("by_role_email", (q) => q.eq("role", role)
              .gte("email", prefix).lt("email", `${prefix}${String.fromCharCode(0xffff)}`))
          : ctx.db.query("users").withIndex("email", (q) => q.gte("email", prefix)
              .lt("email", `${prefix}${String.fromCharCode(0xffff)}`));
      result = await base.order("desc").paginate(pageOptions);
    } else if (needle && needle.length >= 2) {
      const base = ctx.db.query("users").withSearchIndex("search_name", (q) => {
        let searchFilter = q.search("name", needle);
        if (scope) searchFilter = searchFilter.eq("tenantId", scope);
        if (role) searchFilter = searchFilter.eq("role", role);
        return searchFilter;
      });
      result = await base.paginate(pageOptions);
    } else {
      const base = scope
        ? role
          ? ctx.db.query("users").withIndex("by_tenant_role", (q) => q.eq("tenantId", scope).eq("role", role))
          : ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", scope))
        : role
          ? ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", role))
          : ctx.db.query("users");
      result = await base.order("desc").paginate(pageOptions);
    }

    // Platform accounts can carry an active workspace ID, but are not members
    // of that tenant's directory. Filter only after the indexed page so the
    // cursor still advances past those rows.
    const visibleUsers = result.page.filter((u) => !scope || u.role !== ROLES.PLATFORM_ADMIN);
    const tenantIds = [...new Set(visibleUsers.flatMap((u) => u.tenantId ? [u.tenantId] : []))];
    const tenantRows = await Promise.all(tenantIds.map((tenantId) => ctx.db.get(tenantId)));
    const tenantNames = new Map(
      tenantIds.flatMap((tenantId, index) => {
        const name = tenantRows[index]?.name;
        return name ? [[tenantId, name] as const] : [];
      }),
    );

    return {
      ...result,
      page: visibleUsers.map((u) => ({
          _id: u._id,
          name: u.name,
          phone: u.phone,
          email: u.email,
          role: u.role,
          mustChangePassword: u.mustChangePassword ?? false,
          tenantId: u.tenantId ?? null,
          tenantName: u.tenantId ? tenantNames.get(u.tenantId) ?? null : null,
        })),
    };
  },
});

/** Exact, tenant-scoped user total while the bounded count stays safe to read. */
export const directoryCount = query({
  args: {},
  returns: v.union(
    v.object({ available: v.literal(true), totalRecordCount: v.number() }),
    v.object({ available: v.literal(false), totalRecordCount: v.null() }),
  ),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new Error("Not authenticated");
    const caller = await ctx.db.get(userId);
    if (!caller || (caller.role !== ROLES.TENANT_ADMIN && caller.role !== ROLES.PLATFORM_ADMIN)) {
      throw new Error("Forbidden: admins only");
    }
    await assertTenantActive(ctx, caller);
    if (caller.role === ROLES.TENANT_ADMIN && !caller.tenantId) {
      throw new Error("No tenant assigned to this account");
    }

    const scope = caller.tenantId;
    const rows = scope
      ? await ctx.db.query("users")
          .withIndex("by_tenant", (q) => q.eq("tenantId", scope))
          .take(MAX_EXACT_USER_DIRECTORY_COUNT + 1)
      : await ctx.db.query("users").take(MAX_EXACT_USER_DIRECTORY_COUNT + 1);
    if (rows.length > MAX_EXACT_USER_DIRECTORY_COUNT) {
      return { available: false as const, totalRecordCount: null };
    }

    return {
      available: true as const,
      totalRecordCount: scope
        ? rows.filter((row) => row.role !== ROLES.PLATFORM_ADMIN).length
        : rows.length,
    };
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
      name: target.name,
      phone: target.phone,
      role: target.role,
      tenantId: target.tenantId,
    };
  },
});

export const countTenantAdminsForDeletion = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    return (await ctx.db.query("users")
      .withIndex("by_tenant_role", (q) => q.eq("tenantId", args.tenantId).eq("role", ROLES.TENANT_ADMIN))
      .take(2)).length;
  },
});

/**
 * Finalize deletion of an account after the auth library invalidates its
 * sessions. Ledger, task, and audit records are intentionally retained; only
 * sign-in data, personal notifications, and staffing links are removed.
 */
export const deleteUserInternal = aggregateInternalMutation({
  args: {
    userId: v.id("users"),
    actorId: v.id("users"),
    archiveCustomer: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await ctx.db.get(args.actorId);
    const target = await ctx.db.get(args.userId);
    if (!actor || !target) throw new Error("User not found");
    assertPasswordReady(actor);
    const tenant = target.tenantId ? await ctx.db.get(target.tenantId) : null;
    if (!tenant) throw new Error("User's workspace no longer exists");
    if (tenant.deletionStartedAt !== undefined) {
      throw new Error("This workspace is being permanently deleted. User accounts cannot be changed.");
    }
    if (actor._id === target._id) throw new Error("You cannot delete your own account");
    if (actor.role !== ROLES.TENANT_ADMIN && actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete users");
    }
    if (target.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("Platform administrator accounts cannot be deleted here");
    }
    if (target.role === ROLES.TENANT_ADMIN && actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Only a platform administrator can delete a tenant administrator");
    }
    if (actor.role === ROLES.TENANT_ADMIN) {
      if (!actor.tenantId || target.tenantId !== actor.tenantId) {
        throw new Error("Forbidden: that user belongs to another tenant");
      }
      await assertTenantActive(ctx, actor);
    }
    if (!target.tenantId) throw new Error("Unassigned accounts cannot be deleted here");

    if (target.role === ROLES.TENANT_ADMIN) {
      const admins = await ctx.db.query("users")
        .withIndex("by_tenant_role", (q) => q.eq("tenantId", target.tenantId).eq("role", ROLES.TENANT_ADMIN))
        .take(2);
      if (admins.length < 2) throw new Error("Cannot delete the last tenant administrator");
    }

    const linkedClients = await ctx.db.query("clients")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(2);
    if (linkedClients.length > 1) {
      throw new Error("This account is linked to multiple customer records; resolve the links before deletion");
    }
    const linkedClient = linkedClients[0];
    if (linkedClient && linkedClient.tenantId !== target.tenantId) {
      throw new Error("Customer link does not belong to the user's tenant");
    }
    if (linkedClient && target.role !== ROLES.CUSTOMER) {
      throw new Error("A non-customer account is linked to a customer record; resolve the link first");
    }

    // Preflight every auth/operational child collection before writing. The
    // Auth SDK's invalidateSessions helper collects all sessions and all
    // refresh tokens without a bound. Delete the same rows here under explicit
    // limits so account removal remains one atomic, retryable mutation.
    const sessions = await ctx.db.query("authSessions")
      .withIndex("userId", (q) => q.eq("userId", target._id))
      .take(MAX_USER_SESSIONS_FOR_DELETION + 1);
    if (sessions.length > MAX_USER_SESSIONS_FOR_DELETION) {
      throw new Error("This account has too many active sessions for one-step deletion; contact support");
    }
    const refreshTokens: Doc<"authRefreshTokens">[] = [];
    let remainingRefreshTokens = MAX_USER_REFRESH_TOKENS_FOR_DELETION;
    for (const session of sessions) {
      const tokens = await ctx.db.query("authRefreshTokens")
        .withIndex("sessionId", (q) => q.eq("sessionId", session._id))
        .take(remainingRefreshTokens + 1);
      if (tokens.length > remainingRefreshTokens) {
        throw new Error("This account has too much session history for one-step deletion; contact support");
      }
      refreshTokens.push(...tokens);
      remainingRefreshTokens -= tokens.length;
    }
    const accounts = await ctx.db.query("authAccounts")
      .withIndex("userIdAndProvider", (q) => q.eq("userId", target._id))
      .take(MAX_USER_AUTH_ACCOUNTS + 1);
    if (accounts.length > MAX_USER_AUTH_ACCOUNTS) {
      throw new Error("This account has too many sign-in providers for one-step deletion");
    }
    const verificationCodesByAccount = await Promise.all(accounts.map((account) =>
      ctx.db.query("authVerificationCodes")
        .withIndex("accountId", (q) => q.eq("accountId", account._id))
        .take(MAX_USER_VERIFICATION_CODES + 1),
    ));
    const verificationCodes = verificationCodesByAccount.flat();
    if (verificationCodes.length > MAX_USER_VERIFICATION_CODES) {
      throw new Error("This account has unusually large verification history; contact support");
    }
    const assignments = await ctx.db.query("zoneStaffAssignments")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(MAX_USER_ZONE_ASSIGNMENTS + 1);
    if (assignments.length > MAX_USER_ZONE_ASSIGNMENTS) {
      throw new Error("This account has too many staffing assignments for one-step deletion");
    }
    const notifications = await ctx.db.query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(MAX_USER_NOTIFICATIONS + 1);
    if (notifications.length > MAX_USER_NOTIFICATIONS) {
      throw new Error("This account has too many notifications for one-step deletion");
    }

    if (linkedClient) {
      if (args.archiveCustomer && linkedClient.status !== "archived") {
        await ctx.db.patch(linkedClient._id, { status: "archived", userId: undefined });
        await audit(ctx, {
          tenantId: linkedClient.tenantId,
          type: "client.status_changed",
          entity: "clients",
          entityId: linkedClient._id,
          clientId: linkedClient._id,
          actorId: actor._id,
          summary: `Client ${linkedClient.code}: archived while deleting its portal user`,
        });
      } else {
        await ctx.db.patch(linkedClient._id, { userId: undefined });
      }
    }

    for (const token of refreshTokens) await ctx.db.delete(token._id);
    for (const session of sessions) await ctx.db.delete(session._id);
    for (const code of verificationCodes) await ctx.db.delete(code._id);
    for (const account of accounts) await ctx.db.delete(account._id);
    for (const assignment of assignments) await ctx.db.delete(assignment._id);
    for (const notification of notifications) await ctx.db.delete(notification._id);
    await audit(ctx, {
      tenantId: target.tenantId,
      type: "user.deleted",
      entity: "users",
      entityId: target._id,
      actorId: actor._id,
      clientId: linkedClient?._id,
      summary: `User ${target.name ?? target.phone ?? target._id} deleted${args.archiveCustomer ? " and linked customer archived" : ""}`,
    });
    await ctx.db.delete(target._id);
    return { deleted: true, customerArchived: !!linkedClient && args.archiveCustomer };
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

/** Record successful admin account operations without ever storing credentials. */
export const recordAdminAccountEventInternal = internalMutation({
  args: {
    actorId: v.id("users"),
    targetId: v.id("users"),
    operation: v.union(v.literal("created"), v.literal("password_reset")),
  },
  handler: async (ctx, args) => {
    const [actor, target] = await Promise.all([
      ctx.db.get(args.actorId),
      ctx.db.get(args.targetId),
    ]);
    if (!actor || !target || !target.tenantId) throw new Error("User account is unavailable");
    assertPasswordReady(actor);
    if (actor.role !== ROLES.TENANT_ADMIN && actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can audit account administration");
    }
    if (actor.role === ROLES.TENANT_ADMIN) {
      if (actor.tenantId !== target.tenantId) {
        throw new Error("Forbidden: account belongs to another tenant");
      }
      await assertTenantActive(ctx, actor);
      if (target.role === ROLES.PLATFORM_ADMIN) {
        throw new Error("Tenant admins cannot administer platform accounts");
      }
    }
    const tenant = await ctx.db.get(target.tenantId);
    if (!tenant) throw new Error("Account tenant is unavailable");
    if (args.operation === "created" && target.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("Platform administrator accounts cannot be created here");
    }

    await audit(ctx, {
      tenantId: target.tenantId,
      type: args.operation === "created" ? "user.created" : "user.password_reset",
      entity: "users",
      entityId: target._id,
      actorId: actor._id,
      summary: args.operation === "created"
        ? `User account created (role ${target.role ?? "unassigned"})`
        : "Temporary password reset; change required at next sign-in",
    });
    return true;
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
    const name = args.name.trim();
    if (!name) throw new Error("Name is required");
    if (name.length > LIMITS.name) {
      throw new Error(`Name must be ${LIMITS.name} characters or fewer`);
    }
    await ctx.db.patch(userId, { name });
  },
});

/** Tenant/platform admins manage tenant roles; platform-admin grants stay bootstrap-only. */
export const changeRole = mutation({
  args: {
    userId: v.id("users"),
    role: roleValidator,
  },
  handler: async (ctx, args) => {
    const actorId = await getAuthUserId(ctx);
    if (!actorId) throw new Error("Not authenticated");
    const actor = await ctx.db.get(actorId);
    if (!actor) throw new Error("Not authenticated");
    assertPasswordReady(actor);
    if (actor.role !== ROLES.TENANT_ADMIN && actor.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can change user roles");
    }
    await assertTenantActive(ctx, actor);

    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("Tenant user not found");
    if (target._id === actor._id) throw new Error("You cannot change your own role");
    if (target.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("Platform administrator accounts cannot be changed here");
    }
    if (!target.tenantId) throw new Error("Tenant user not found");
    if (args.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("The platform administrator role cannot be assigned here");
    }
    if (actor.role === ROLES.TENANT_ADMIN && actor.tenantId !== target.tenantId) {
      throw new Error("Forbidden: that user belongs to another tenant");
    }

    const tenant = await ctx.db.get(target.tenantId);
    if (!tenant) throw new Error("User's workspace no longer exists");
    if (tenant.deletionStartedAt !== undefined) {
      throw new Error("This workspace is being permanently deleted. User accounts cannot be changed.");
    }

    if (target.role === args.role) return { changed: false, role: args.role };
    if (target.role === ROLES.TENANT_ADMIN && args.role !== ROLES.TENANT_ADMIN) {
      const tenantAdmins = await ctx.db.query("users")
        .withIndex("by_tenant_role", (q) =>
          q.eq("tenantId", target.tenantId).eq("role", ROLES.TENANT_ADMIN),
        )
        .take(2);
      if (tenantAdmins.length < 2) {
        throw new Error("Cannot remove the last tenant administrator");
      }
    }

    await ctx.db.patch(target._id, { role: args.role });
    await audit(ctx, {
      tenantId: target.tenantId,
      type: "user.role_changed",
      entity: "users",
      entityId: target._id,
      actorId: actor._id,
      summary: `User role changed from ${target.role ?? "unassigned"} to ${args.role}`,
    });
    return { changed: true, role: args.role };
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

    // A role-index range sees every current role while omitting role-less rows,
    // avoiding an O(all-users) bootstrap scan. `collector` is the first
    // lexicographic member of the fixed role union; any assigned role follows.
    const existingRole = await ctx.db.query("users")
      .withIndex("by_role", (q) => q.gte("role", ROLES.COLLECTOR))
      .first();
    if (existingRole) {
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
  if (tenant.deletionStartedAt !== undefined) {
    throw new Error("This workspace is being permanently deleted. Access is disabled.");
  }
  if (tenant.archived) {
    throw new Error("This workspace has been archived by the platform administrator. Access is disabled.");
  }
}

/** Platform admins may manage archived workspaces, but not one being purged. */
async function requireTenantNotDeletingForAdminAction(
  ctx: ActionCtx,
  tenantId: Id<"tenants">,
): Promise<void> {
  const tenant = await ctx.runQuery(api.tenantAdmin.getTenantInternal, { tenantId });
  if (!tenant) throw new Error("Tenant not found");
  if (tenant.deletionStartedAt !== undefined) {
    throw new Error("This workspace is being permanently deleted. Access is disabled.");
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
    if (tenant.deletionStartedAt !== undefined) {
      throw new Error("This workspace is being permanently deleted. Access is disabled.");
    }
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
    const tenantName = args.name.trim();
    const adminName = args.adminName.trim();
    if (!tenantName) throw new Error("Workspace name is required");
    if (!adminName) throw new Error("Administrator name is required");
    if (args.adminPassword.length < 8) {
      throw new Error("Password must be at least 8 characters");
    }
    const phone = normalizePhone(args.adminPhone);
    const exists = await ctx.runQuery(api.users.byPhone, { phone });
    if (exists) throw new Error(`An account already exists for ${phone}`);

    const tenantId = await ctx.runMutation(api.tenants.createForAdminInternal, {
      name: tenantName,
      actorId: caller.userId,
      adminPhone: phone,
    });
    let adminUser: Awaited<ReturnType<typeof createAccount>>["user"];
    try {
      ({ user: adminUser } = await createAccount(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret: args.adminPassword },
        profile: {
          phone,
          phoneVerificationTime: Date.now(),
          name: adminName,
          role: ROLES.TENANT_ADMIN,
          tenantId,
          mustChangePassword: true,
        },
        shouldLinkViaEmail: false,
        shouldLinkViaPhone: true,
      }));
    } catch {
      // Auth provider failures can have an uncertain outcome. Keep the newly
      // created tenant intact and tell the operator to inspect it before retry.
      return { status: "incomplete", stage: "admin_account", tenantId: tenantId as string };
    }

    // Platform admins land inside the tenant they just created (context
    // switches to it) — tenant admins stay in their own workspace.
    try {
      await ctx.runMutation(api.settings.ensure, { tenantId });
      if (caller.user.role === ROLES.PLATFORM_ADMIN) {
        await ctx.runMutation(api.users.setActiveTenantInternal, {
          userId: caller.userId,
          tenantId,
        });
      }
      await ctx.runMutation(api.tenants.completeAdminProvisioningInternal, {
        actorId: caller.userId,
        tenantId,
      });
    } catch {
      // The Auth user and tenant now exist. Avoid reporting a total failure
      // that could lead to a blind duplicate retry.
      return {
        status: "incomplete",
        stage: "workspace_setup",
        tenantId: tenantId as string,
        adminUserId: adminUser._id as string,
      };
    }
    return { status: "complete", tenantId: tenantId as string, adminUserId: adminUser._id as string };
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
    if (args.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("The platform administrator role cannot be assigned here");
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
        name: trimmedName,
        role: args.role,
        tenantId,
        mustChangePassword: true,
      },
      shouldLinkViaEmail: false,
      shouldLinkViaPhone: true,
    });
    let auditRecorded = false;
    try {
      auditRecorded = await ctx.runMutation(api.users.recordAdminAccountEventInternal, {
        actorId: caller.userId,
        targetId: newUser._id,
        operation: "created",
      });
    } catch {
      // Credential creation has already succeeded in the auth provider. Return
      // success with an explicit audit warning instead of inviting duplicate
      // account retries after a separate history-write failure.
    }
    return { userId: newUser._id as string, phone, auditRecorded };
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
    if (caller.user.role === ROLES.PLATFORM_ADMIN && target.tenantId) {
      await requireTenantNotDeletingForAdminAction(ctx, target.tenantId);
    }
    await ctx.runMutation(api.users.markMustChangePassword, {
      userId: args.userId,
      value: true,
    });
    try {
      await modifyAccountCredentials(ctx, {
        provider: "phonepassword",
        account: { id: target.phone, secret: args.tempPassword },
      });
    } catch {
      // The credential provider may have applied the change before timing out.
      // Keep the forced-change gate in place so either credential cannot be
      // used to enter the application without rotation.
      throw new Error(
        "Password reset outcome is uncertain. The account is flagged to change its password at sign-in; verify access before retrying.",
      );
    }
    let auditRecorded = false;
    try {
      auditRecorded = await ctx.runMutation(api.users.recordAdminAccountEventInternal, {
        actorId: caller.userId,
        targetId: args.userId,
        operation: "password_reset",
      });
    } catch {
      // The password is already reset. The return value lets the UI explain
      // that history recording failed without reporting a failed reset.
    }
    return { auditRecorded };
  },
});

/** Delete a non-platform user account while preserving financial/audit rows. */
export const deleteUser = action({
  args: {
    userId: v.id("users"),
    archiveCustomer: v.boolean(),
  },
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx);
    if (!caller) throw new Error("Not authenticated");
    if (caller.user.role !== ROLES.TENANT_ADMIN && caller.user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete users");
    }
    const target = await ctx.runQuery(api.users.getUserForAdmin, { userId: args.userId });
    if (!target) throw new Error("User not found");
    if (target._id === caller.userId) throw new Error("You cannot delete your own account");
    if (target.role === ROLES.PLATFORM_ADMIN) {
      throw new Error("Platform administrator accounts cannot be deleted here");
    }
    if (caller.user.role === ROLES.TENANT_ADMIN) {
      if (!caller.user.tenantId || target.tenantId !== caller.user.tenantId) {
        throw new Error("Forbidden: that user belongs to another tenant");
      }
      if (target.role === ROLES.TENANT_ADMIN) {
        throw new Error("Only a platform administrator can delete a tenant administrator");
      }
      await requireActiveTenantForAdminAction(ctx, caller.user.tenantId);
    }
    if (!target.tenantId) throw new Error("Unassigned accounts cannot be deleted here");
    const targetTenant = await ctx.runQuery(api.tenantAdmin.getTenantInternal, {
      tenantId: target.tenantId,
    });
    if (!targetTenant) throw new Error("User's workspace no longer exists");
    if (targetTenant.deletionStartedAt !== undefined) {
      throw new Error("This workspace is being permanently deleted. User accounts cannot be changed.");
    }
    if (args.archiveCustomer && target.role !== ROLES.CUSTOMER) {
      throw new Error("Only a customer portal account can archive a linked customer");
    }
    if (target.role === ROLES.TENANT_ADMIN &&
      (await ctx.runQuery(api.users.countTenantAdminsForDeletion, { tenantId: target.tenantId })) < 2) {
      throw new Error("Cannot delete the last tenant administrator");
    }

    // The internal mutation removes sessions and refresh tokens atomically
    // with credentials and the user row, using explicit read/write bounds.
    return await ctx.runMutation(api.users.deleteUserInternal, {
      userId: args.userId,
      actorId: caller.userId,
      archiveCustomer: args.archiveCustomer,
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
