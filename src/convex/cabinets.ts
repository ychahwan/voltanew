import { v } from "convex/values";
import { query, mutation } from "./_generated/server";
import { requireStaff, requireTenantId, canManageNetwork } from "./roles";
import { ROLES } from "./schema";

const cabinetKind = v.union(v.literal("tv"), v.literal("electricity"));
const cabinetStatus = v.union(
  v.literal("operational"),
  v.literal("maintenance"),
  v.literal("offline"),
);

export const list = query({
  args: { kind: v.optional(cabinetKind) },
  handler: async (ctx, args) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return [];
    let cabinets = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    if (args.kind) cabinets = cabinets.filter((c) => c.kind === args.kind);
    return cabinets.sort((a, b) => a.code.localeCompare(b.code));
  },
});

export const get = query({
  args: { id: v.id("cabinets") },
  handler: async (ctx, args) => {
    const { tenantId } = await requireTenantId(ctx);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet || cabinet.tenantId !== tenantId) return null;
    return cabinet;
  },
});

export const create = mutation({
  args: {
    kind: cabinetKind,
    name: v.string(),
    code: v.string(),
    location: v.string(),
    gpsLat: v.optional(v.number()),
    gpsLng: v.optional(v.number()),
    status: v.optional(cabinetStatus),
  },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    const { tenantId } = await requireTenantId(ctx);
    canManageNetwork(user);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
      .unique();
    if (dup) throw new Error(`Cabinet code ${code} already exists`);

    return await ctx.db.insert("cabinets", {
      tenantId,
      kind: args.kind,
      name: args.name.trim(),
      code,
      location: args.location.trim(),
      gpsLat: args.gpsLat,
      gpsLng: args.gpsLng,
      status: args.status ?? "operational",
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("cabinets"),
    name: v.optional(v.string()),
    location: v.optional(v.string()),
    gpsLat: v.optional(v.number()),
    gpsLng: v.optional(v.number()),
    status: v.optional(cabinetStatus),
  },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    canManageNetwork(user);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) throw new Error("Cabinet not found");
    await requireStaff(ctx, cabinet.tenantId);

    const patch: Partial<typeof cabinet> = {};
    if (args.name !== undefined) patch.name = args.name.trim();
    if (args.location !== undefined) patch.location = args.location.trim();
    if (args.gpsLat !== undefined) patch.gpsLat = args.gpsLat;
    if (args.gpsLng !== undefined) patch.gpsLng = args.gpsLng;
    if (args.status !== undefined) patch.status = args.status;
    await ctx.db.patch(args.id, patch);
  },
});

export const remove = mutation({
  args: { id: v.id("cabinets") },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete cabinets");
    }
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) return;
    await requireStaff(ctx, cabinet.tenantId);

    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.id))
      .first();
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.id))
      .first();
    if (cables || switches) {
      throw new Error("Cabinet still has attached cables/switches; reassign them first");
    }
    await ctx.db.delete(args.id);
  },
});
