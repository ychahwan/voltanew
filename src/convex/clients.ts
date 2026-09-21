import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import {
  requireTenantId,
  requireStaff,
  requireUser,
  canManageClients,
} from "./roles";
import { ROLES } from "./schema";

const clientStatus = v.union(
  v.literal("active"),
  v.literal("suspended"),
  v.literal("archived"),
);

export const list = query({
  args: {
    search: v.optional(v.string()),
    status: v.optional(clientStatus),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);

    // Customers only ever see their own linked account.
    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      return own ? [own] : [];
    }

    if (!tenantId) return [];
    let clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    if (args.status) clients = clients.filter((c) => c.status === args.status);
    const search = args.search?.trim().toLowerCase();
    if (search) {
      clients = clients.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          c.code.toLowerCase().includes(search) ||
          c.address.toLowerCase().includes(search),
      );
    }
    return clients.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const get = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.id);
    if (!client) return null;
    if (user.role === ROLES.CUSTOMER) {
      return client.userId === user._id ? client : null;
    }
    if (client.tenantId !== user.tenantId && user.role !== ROLES.PLATFORM_ADMIN) {
      return null;
    }
    return client;
  },
});

export const nextCode = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return "CL-000001";
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    return `CL-${String(clients.length + 1).padStart(6, "0")}`;
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    family: v.optional(v.string()),
    address: v.string(),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const code = `CL-${String(clients.length + 1).padStart(6, "0")}`;

    return await ctx.db.insert("clients", {
      tenantId,
      name: args.name.trim(),
      family: args.family?.trim(),
      address: args.address.trim(),
      building: args.building?.trim(),
      street: args.street?.trim(),
      code,
      status: "active",
      balanceDue: 0,
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("clients"),
    name: v.optional(v.string()),
    family: v.optional(v.string()),
    address: v.optional(v.string()),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
    status: v.optional(clientStatus),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);

    const patch: Partial<typeof client> = {};
    for (const field of ["name", "family", "address", "building", "street"] as const) {
      if (args[field] !== undefined) patch[field] = args[field]!.trim();
    }
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(args.id, patch);
  },
});

export const remove = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete clients");
    }
    const client = await ctx.db.get(args.id);
    if (!client) return;
    await requireStaff(ctx, client.tenantId);

    // Soft-archive policy: keep billing history intact.
    await ctx.db.patch(args.id, { status: "archived" });
  },
});

/** Link a customer-portal user to this client account (office/admin). */
export const linkUser = mutation({
  args: { id: v.id("clients"), email: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);

    const target = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", args.email.trim().toLowerCase()))
      .unique();
    if (!target) throw new Error(`No signed-up user with email ${args.email}`);

    await ctx.db.patch(target._id, {
      role: ROLES.CUSTOMER,
      tenantId: client.tenantId,
    });
    await ctx.db.patch(args.id, { userId: target._id });
  },
});
