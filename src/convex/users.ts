import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import {
  getCurrentUser,
  requireUser,
  requireTenantAdmin,
  canManageClients,
  canManageSettings,
  type AppUser,
} from "./roles";
import { ROLES, roleValidator } from "./schema";

// ── Queries ──────────────────────────────────────────────────────────────────

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return null;
    return user;
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const admin = await requireTenantAdmin(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.gte("email", ""))
      .collect();
    // users table has no tenant index; filter in-band (fine at admin-team scale)
    return users
      .filter((u) => u.tenantId === admin.tenantId)
      .map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role }));
  },
});

export const listAssignable = query({
  args: {},
  handler: async (ctx) => {
    const admin = await requireTenantAdmin(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.gte("email", ""))
      .collect();
    return users
      .filter(
        (u) =>
          u.tenantId === admin.tenantId &&
          u.role !== ROLES.CUSTOMER &&
          u.role !== ROLES.PLATFORM_ADMIN,
      )
      .map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role }));
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

/** Tenant admin sets a role for an existing signed-up user (by email). */
export const setRoleByEmail = mutation({
  args: {
    email: v.string(),
    role: roleValidator,
    makeSelfTenantBootstrap: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const meUser = await requireUser(ctx);

    // Bootstrap: if no tenant admin exists yet, the first user may claim it.
    const existingAdmins = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.gte("email", ""))
      .collect()
      .then((us) =>
        us.filter((u) => u.role === ROLES.TENANT_ADMIN && u.tenantId === meUser.tenantId),
      );

    const isBootstrap =
      args.makeSelfTenantBootstrap === true && existingAdmins.length === 0;

    if (!isBootstrap) {
      await requireTenantAdmin(ctx);
    } else {
      if (!meUser.tenantId) throw new Error("No tenant assigned to this account");
    }

    const email = args.email.trim().toLowerCase();
    const target = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", email))
      .unique();
    if (!target) throw new Error(`No user found with email ${email}`);

    if (target.role === ROLES.PLATFORM_ADMIN && !isBootstrap) {
      throw new Error("Cannot change a platform admin's role");
    }

    await ctx.db.patch(target._id, { role: args.role });
    return target._id;
  },
});

/** Self-service bootstrap: first user of a tenant becomes tenant admin. */
export const claimTenantAdmin = mutation({
  args: { tenantName: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const meUser = await requireUser(ctx);
    if (meUser.role === ROLES.PLATFORM_ADMIN) return meUser._id;
    if (meUser.tenantId && meUser.role) {
      throw new Error("This account already has a role/tenant assignment");
    }

    let tenantId = meUser.tenantId;
    if (!tenantId) {
      tenantId = await ctx.db.insert("tenants", {
        name: args.tenantName?.trim() || "My Utility",
        createdAt: Date.now(),
      });
    }

    await ctx.db.patch(meUser._id, {
      role: ROLES.TENANT_ADMIN,
      tenantId,
    });
    await ctx.db.insert("settings", {
      tenantId,
      currency: "USD",
      defaultCablePrice: 500, // $5.00
      kwhRate: 10, // $0.10 / kWh
      fixedKwhFee: 300,
      stationStatus: "operational",
      switchTypePrices: {
        "5A": 200,
        "10A": 300,
        "15A": 400,
        "20A": 600,
        TRIPHASE: 1500,
      },
    });
    return meUser._id;
  },
});

export const updateProfile = mutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const user: AppUser = await requireUser(ctx);
    await ctx.db.patch(user._id, { name: args.name.trim() });
  },
});

export const myPermissions = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return {
      canManageClients: canManageClients(user),
      canManageSettings: canManageSettings(user),
    };
  },
});
