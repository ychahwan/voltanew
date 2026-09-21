import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireTenantId, requireUser, canManageNetwork, requireStaff } from "./roles";
import { ROLES, SWITCH_TYPES, switchTypeValidator, switchBillingModeValidator } from "./schema";

// ── TV cables ────────────────────────────────────────────────────────────────

export const listTvCables = query({
  args: {
    clientId: v.optional(v.id("clients")),
    cabinetId: v.optional(v.id("cabinets")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);

    if (user.role === ROLES.CUSTOMER) {
      if (!args.clientId) return [];
      const client = await ctx.db.get(args.clientId);
      if (!client || client.userId !== user._id) return [];
      return await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }

    if (!tenantId) return [];
    if (args.clientId) {
      return await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }
    if (args.cabinetId) {
      return await ctx.db
        .query("tvCables")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .collect();
    }
    return await ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

export const createTvCable = mutation({
  args: {
    clientId: v.id("clients"),
    cabinetId: v.id("cabinets"),
    code: v.string(),
    price: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const client = await ctx.db.get(args.clientId);
    if (!client || client.tenantId !== tenantId) throw new Error("Client not found in your tenant");
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) throw new Error("Cabinet not found in your tenant");
    if (cabinet.kind !== "tv") throw new Error("Cable must attach to a TV cabinet");

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("tvCables")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
      .unique();
    if (dup) throw new Error(`TV cable code ${code} already exists`);

    return await ctx.db.insert("tvCables", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      price: args.price,
      status: "active",
    });
  },
});

export const updateTvCable = mutation({
  args: {
    id: v.id("tvCables"),
    price: v.optional(v.number()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const cable = await ctx.db.get(args.id);
    if (!cable) throw new Error("TV cable not found");
    await requireStaff(ctx, cable.tenantId);
    const patch: Partial<typeof cable> = {};
    if (args.price !== undefined) patch.price = args.price;
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(args.id, patch);
  },
});

export const removeTvCable = mutation({
  args: { id: v.id("tvCables") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const cable = await ctx.db.get(args.id);
    if (!cable) return;
    await requireStaff(ctx, cable.tenantId);
    await ctx.db.delete(args.id);
  },
});

// ── Electricity switches ─────────────────────────────────────────────────────

export const listSwitches = query({
  args: {
    clientId: v.optional(v.id("clients")),
    cabinetId: v.optional(v.id("cabinets")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);

    if (user.role === ROLES.CUSTOMER) {
      if (!args.clientId) return [];
      const client = await ctx.db.get(args.clientId);
      if (!client || client.userId !== user._id) return [];
      return await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }

    if (!tenantId) return [];
    if (args.clientId) {
      return await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }
    if (args.cabinetId) {
      return await ctx.db
        .query("switches")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .collect();
    }
    return await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

export const createSwitch = mutation({
  args: {
    clientId: v.id("clients"),
    cabinetId: v.id("cabinets"),
    code: v.string(),
    cableCode: v.string(),
    type: switchTypeValidator,
    billingMode: switchBillingModeValidator,
    price: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const client = await ctx.db.get(args.clientId);
    if (!client || client.tenantId !== tenantId) throw new Error("Client not found in your tenant");
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) throw new Error("Cabinet not found in your tenant");
    if (cabinet.kind !== "electricity") throw new Error("Switch must attach to an electricity cabinet");
    if (!SWITCH_TYPES.includes(args.type)) throw new Error("Invalid switch type");

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("switches")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
      .unique();
    if (dup) throw new Error(`Switch code ${code} already exists`);

    return await ctx.db.insert("switches", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      cableCode: args.cableCode.trim().toUpperCase(),
      type: args.type,
      billingMode: args.billingMode,
      price: args.price,
      status: "active",
    });
  },
});

export const updateSwitch = mutation({
  args: {
    id: v.id("switches"),
    billingMode: v.optional(switchBillingModeValidator),
    price: v.optional(v.number()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const sw = await ctx.db.get(args.id);
    if (!sw) throw new Error("Switch not found");
    await requireStaff(ctx, sw.tenantId);
    const patch: Partial<typeof sw> = {};
    if (args.billingMode !== undefined) patch.billingMode = args.billingMode;
    if (args.price !== undefined) patch.price = args.price;
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(args.id, patch);
  },
});

export const removeSwitch = mutation({
  args: { id: v.id("switches") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const sw = await ctx.db.get(args.id);
    if (!sw) return;
    await requireStaff(ctx, sw.tenantId);
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", args.id))
      .first();
    if (readings) {
      // Keep billing history consistent: archive instead of delete.
      await ctx.db.patch(args.id, { status: "archived" });
      return;
    }
    await ctx.db.delete(args.id);
  },
});
