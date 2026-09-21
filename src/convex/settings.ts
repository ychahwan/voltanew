import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireTenantAdmin, requireTenantId, canManageSettings } from "./roles";
import { currencyValidator } from "./schema";

export const get = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return null;
    const s = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    return s ?? null;
  },
});

export const update = mutation({
  args: {
    currency: v.optional(currencyValidator),
    defaultCablePrice: v.optional(v.number()),
    kwhRate: v.optional(v.number()),
    fixedKwhFee: v.optional(v.number()),
    stationStatus: v.optional(
      v.union(v.literal("operational"), v.literal("maintenance"), v.literal("offline")),
    ),
    switchTypePrices: v.optional(v.record(v.string(), v.number())),
  },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    canManageSettings(user);
    const { tenantId } = await requireTenantAdmin(ctx);

    const existing = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();

    if (!existing) {
      await ctx.db.insert("settings", {
        tenantId,
        currency: args.currency ?? "USD",
        defaultCablePrice: args.defaultCablePrice ?? 500,
        kwhRate: args.kwhRate,
        fixedKwhFee: args.fixedKwhFee,
        stationStatus: args.stationStatus ?? "operational",
        switchTypePrices: args.switchTypePrices,
      });
      return;
    }

    const patch: Partial<typeof existing> = {};
    if (args.currency !== undefined) patch.currency = args.currency;
    if (args.defaultCablePrice !== undefined) patch.defaultCablePrice = args.defaultCablePrice;
    if (args.kwhRate !== undefined) patch.kwhRate = args.kwhRate;
    if (args.fixedKwhFee !== undefined) patch.fixedKwhFee = args.fixedKwhFee;
    if (args.stationStatus !== undefined) patch.stationStatus = args.stationStatus;
    if (args.switchTypePrices !== undefined) patch.switchTypePrices = args.switchTypePrices;
    await ctx.db.patch(existing._id, patch);
  },
});


