import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireTenantId, requireUser, canRecordReadings, requireStaff } from "./roles";
import { ROLES } from "./schema";

export const listByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    return await ctx.db
      .query("readings")
      .withIndex("by_tenant_period", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .collect();
  },
});

export const listByClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && client.userId !== user._id) return [];
    return await ctx.db
      .query("readings")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .collect();
  },
});

export const record = mutation({
  args: {
    switchId: v.id("switches"),
    year: v.number(),
    month: v.number(),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");

    const sw = await ctx.db.get(args.switchId);
    if (!sw || sw.tenantId !== tenantId) throw new Error("Switch not found in your tenant");
    if (sw.status !== "active") throw new Error("Switch is not active");
    if (args.month < 1 || args.month > 12) throw new Error("Invalid month");

    // find previous reading (latest before this period)
    const all = await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", args.switchId))
      .collect();
    const prior = all
      .filter((r) => r.year < args.year || (r.year === args.year && r.month < args.month))
      .sort((a, b) => b.year - a.year || b.month - a.month)[0];

    const prevValue = prior?.currValue ?? 0;
    const kwh = args.currValue - prevValue;
    if (kwh < 0) throw new Error(
      `Current value (${args.currValue}) is below previous reading (${prevValue})`,
    );

    const dup = all.find((r) => r.year === args.year && r.month === args.month);
    if (dup) throw new Error(`A reading for ${args.month}/${args.year} already exists for this switch`);

    return await ctx.db.insert("readings", {
      tenantId,
      switchId: args.switchId,
      clientId: sw.clientId,
      year: args.year,
      month: args.month,
      prevValue,
      currValue: args.currValue,
      kwh,
      recordedBy: user._id,
      createdAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { id: v.id("readings") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const reading = await ctx.db.get(args.id);
    if (!reading) return;
    await requireStaff(ctx, reading.tenantId);
    await ctx.db.delete(args.id);
  },
});
