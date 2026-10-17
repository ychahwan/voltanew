import { v } from "convex/values";
import { query, mutation, internalMutation, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireUser,
  canManageNetwork,
  canViewNetwork,
  requireStaff,
} from "./roles";
import { ROLES, switchBillingModeValidator } from "./schema";
import { audit } from "./events";
import { switchTypeLabel } from "../lib/switch-types";
import type { SwitchTypeDef } from "../lib/switch-types";
import { assertStatusTransition, assertValidPricing } from "../lib/network-validation";

/**
 * The tenant's switch-type catalog (settings.switchTypes). No default: a
 * tenant without a catalog simply has no selectable switch types until the
 * admin defines them in Settings → Electricity.
 */
async function getSwitchTypeCatalog(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
): Promise<NonNullable<Doc<"settings">["switchTypes"]>> {
  const s = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  return s?.switchTypes ?? [];
}

/** True when the stored label matches one of the tenant's catalog entries. */
function isValidSwitchType(type: string, catalog: readonly SwitchTypeDef[]): boolean {
  return catalog.some((d) => switchTypeLabel(d) === type);
}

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
      if (!client || client.userId !== user._id || client.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect()).filter((cable) => cable.tenantId === tenantId);
    }

    canViewNetwork(user);

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: same tenant guard as listSwitches (cable codes/prices are
      // tenant-private).
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect()).filter((cable) => cable.tenantId === tenantId);
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("tvCables")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .collect()).filter((cable) => cable.tenantId === tenantId);
    }
    return await ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

const priceModeValidator = v.union(
  v.literal("official"),
  v.literal("fixed"),
  v.literal("percent"),
);

export const createTvCable = mutation({
  args: {
    clientId: v.id("clients"),
    cabinetId: v.id("cabinets"),
    code: v.string(),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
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

    assertValidPricing(args.priceMode ?? "official", args.price, args.percentOf);

    const id = await ctx.db.insert("tvCables", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      price: args.priceMode === "fixed" ? args.price : undefined,
      priceMode: args.priceMode ?? "official",
      percentOf: args.priceMode === "percent" ? args.percentOf : undefined,
      waived: args.waived ?? false,
      status: "active",
    });
    await audit(ctx, {
      tenantId,
      type: "cable.created",
      entity: "tvCables",
      entityId: id,
      actorId: user._id,
      clientId: args.clientId,
      summary: `TV cable ${code} added`,
    });
    // Mirror onto the cabinet's history so attaching shows up there too.
    await audit(ctx, {
      tenantId,
      type: "cabinet.cable_attached",
      entity: "cabinets",
      entityId: args.cabinetId,
      actorId: user._id,
      clientId: args.clientId,
      summary: `TV cable ${code} attached`,
    });
    return id;
  },
});

export const updateTvCable = mutation({
  args: {
    id: v.string(),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
    clientId: v.optional(v.id("clients")), // re-map to another client
    cabinetId: v.optional(v.id("cabinets")), // re-map to another (TV) cabinet
    expectedCabinetId: v.optional(v.id("cabinets")), // compare-and-set for transfers
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const cableId = ctx.db.normalizeId("tvCables", args.id);
    if (!cableId) throw new Error("TV cable not found");
    const cable = await ctx.db.get(cableId);
    if (!cable) throw new Error("TV cable not found");
    await requireStaff(ctx, cable.tenantId);
    if (args.expectedCabinetId !== undefined && cable.cabinetId !== args.expectedCabinetId) {
      throw new Error("This cable was moved by another operator. Refresh and try again.");
    }
    const patch: Partial<typeof cable> = {};
    const pricingChanged = args.price !== undefined || args.priceMode !== undefined || args.percentOf !== undefined;
    if (pricingChanged) {
      const nextPriceMode = args.priceMode ?? cable.priceMode ?? "official";
      const nextPrice = args.price ?? cable.price;
      const nextPercent = args.percentOf ?? cable.percentOf;
      assertValidPricing(nextPriceMode, nextPrice, nextPercent);
      if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
      if (nextPriceMode === "fixed") {
        if (args.price !== undefined || args.priceMode !== undefined) patch.price = nextPrice;
        patch.percentOf = undefined;
      } else if (nextPriceMode === "percent") {
        if (args.percentOf !== undefined || args.priceMode !== undefined) patch.percentOf = nextPercent;
        patch.price = undefined;
      } else if (args.priceMode !== undefined) {
        patch.price = undefined;
        patch.percentOf = undefined;
      }
    }
    if (args.waived !== undefined) patch.waived = args.waived;
    if (args.status !== undefined) {
      assertStatusTransition(cable.status, args.status);
      patch.status = args.status;
    }
    if (args.clientId !== undefined) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== cable.tenantId) {
        throw new Error("Client not found in your tenant");
      }
      patch.clientId = args.clientId;
    }
    if (args.cabinetId !== undefined) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== cable.tenantId) {
        throw new Error("Cabinet not found in your tenant");
      }
      if (cabinet.kind !== "tv") throw new Error("Cable must attach to a TV cabinet");
      const client = await ctx.db.get(args.clientId ?? cable.clientId);
      if (!client || client.tenantId !== cable.tenantId) {
        throw new Error("Cable client is no longer valid in this tenant");
      }
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(cableId, patch);

    const changes: string[] = [];
    if (args.status !== undefined && args.status !== cable.status)
      changes.push(`status ${cable.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (cable.waived ?? false))
      changes.push(args.waived ? "waived from billing" : "waiver removed");
    if (args.clientId !== undefined && args.clientId !== cable.clientId)
      changes.push("moved to another client");
    if (args.cabinetId !== undefined && args.cabinetId !== cable.cabinetId)
      changes.push("moved to another cabinet");
    if (args.price !== undefined && args.price !== cable.price)
      changes.push("price changed");
    if (args.priceMode !== undefined && args.priceMode !== (cable.priceMode ?? "official"))
      changes.push(`pricing mode → ${args.priceMode}`);
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: cable.tenantId,
        type: "cable.updated",
        entity: "tvCables",
        entityId: args.id,
        actorId: user._id,
        clientId: cable.clientId,
        summary: `TV cable ${cable.code}: ${changes.join(", ")}`,
      });
    }
    // Mirror cabinet moves onto both cabinets' histories.
    if (args.cabinetId !== undefined && args.cabinetId !== cable.cabinetId) {
      await audit(ctx, {
        tenantId: cable.tenantId,
        type: "cabinet.cable_detached",
        entity: "cabinets",
        entityId: cable.cabinetId,
        actorId: user._id,
        clientId: cable.clientId,
        summary: `TV cable ${cable.code} detached`,
      });
      await audit(ctx, {
        tenantId: cable.tenantId,
        type: "cabinet.cable_attached",
        entity: "cabinets",
        entityId: args.cabinetId,
        actorId: user._id,
        clientId: patch.clientId ?? cable.clientId,
        summary: `TV cable ${cable.code} attached`,
      });
    }
    // Mirror client re-maps onto both clients' histories.
    if (args.clientId !== undefined && args.clientId !== cable.clientId) {
      await audit(ctx, {
        tenantId: cable.tenantId,
        type: "client.cable_unmapped",
        entity: "clients",
        entityId: cable.clientId,
        actorId: user._id,
        clientId: cable.clientId,
        summary: `TV cable ${cable.code} moved to another client`,
      });
      await audit(ctx, {
        tenantId: cable.tenantId,
        type: "client.cable_mapped",
        entity: "clients",
        entityId: args.clientId,
        actorId: user._id,
        clientId: args.clientId,
        summary: `TV cable ${cable.code} mapped to this client`,
      });
    }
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
    await audit(ctx, {
      tenantId: cable.tenantId,
      type: "cable.removed",
      entity: "tvCables",
      entityId: args.id,
      actorId: user._id,
      clientId: cable.clientId,
      summary: `TV cable ${cable.code} removed`,
    });
    await audit(ctx, {
      tenantId: cable.tenantId,
      type: "cabinet.cable_detached",
      entity: "cabinets",
      entityId: cable.cabinetId,
      actorId: user._id,
      clientId: cable.clientId,
      summary: `TV cable ${cable.code} removed from cabinet`,
    });
    await ctx.db.delete(args.id);
  },
});

/** Internal: create a TV cable without permission checks (demo seeding). */
export const createTvCableInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    cabinetId: v.id("cabinets"),
    clientId: v.id("clients"),
    code: v.string(),
    price: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("tvCables", {
      tenantId: args.tenantId,
      cabinetId: args.cabinetId,
      clientId: args.clientId,
      code: args.code.toUpperCase(),
      price: args.price,
      status: "active",
    });
  },
});

/** Internal: create a switch without permission checks (demo seeding). */
export const createSwitchInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    cabinetId: v.id("cabinets"),
    clientId: v.id("clients"),
    code: v.string(),
    cableCode: v.string(),
    type: v.string(), // canonical label from the tenant's catalog
    billingMode: switchBillingModeValidator,
    price: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("switches", {
      tenantId: args.tenantId,
      cabinetId: args.cabinetId,
      clientId: args.clientId,
      code: args.code.toUpperCase(),
      cableCode: args.cableCode.toUpperCase(),
      type: args.type,
      billingMode: args.billingMode,
      price: args.price,
      status: "active",
    });
  },
});

// ── Electricity switches ─────────────────────────────────────────────────────

/** Full switch doc for the details popup. */
export const getSwitch = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    canViewNetwork(user);
    if (!tenantId) return null;
    const switchId = ctx.db.normalizeId("switches", args.id);
    if (!switchId) return null;
    const sw = await ctx.db.get(switchId);
    if (!sw || sw.tenantId !== tenantId) return null;
    return sw;
  },
});

/** Single TV cable lookup for the details popup. */
export const getTvCable = query({
  args: { id: v.id("tvCables") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    canViewNetwork(user);
    if (!tenantId) return null;
    const cable = await ctx.db.get(args.id);
    if (!cable || cable.tenantId !== tenantId) return null;
    return cable;
  },
});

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
      if (!client || client.userId !== user._id || client.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect()).filter((sw) => sw.tenantId === tenantId);
    }

    canViewNetwork(user);

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: staff may only query their own tenant's client — without
      // this, any staff member could list another tenant's switches (meter
      // codes, prices, waived flags) by passing foreign client ids.
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect()).filter((sw) => sw.tenantId === tenantId);
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
      return (await ctx.db
        .query("switches")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .collect()).filter((sw) => sw.tenantId === tenantId);
    }
    return await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
  },
});

/** Bounded, tenant-scoped candidates for moving an existing asset. */
export const mappingCandidates = query({
  args: {
    kind: v.union(v.literal("cable"), v.literal("switch")),
    cabinetId: v.id("cabinets"),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    canManageNetwork(user);
    const destination = await ctx.db.get(args.cabinetId);
    const expectedKind = args.kind === "cable" ? "tv" : "electricity";
    if (!destination || destination.tenantId !== tenantId || destination.kind !== expectedKind) {
      return [];
    }
    const search = args.search?.trim().toUpperCase();
    const source = args.kind === "cable" ? "tvCables" : "switches";
    const rows = search
      ? await ctx.db
          .query(source)
          .withIndex("by_tenant_code", (q) =>
            q.eq("tenantId", tenantId).gte("code", search).lt("code", `${search}\uffff`),
          )
          .take(100)
      : await ctx.db
          .query(source)
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .take(100);
    const candidates = rows.filter((row) => row.cabinetId !== args.cabinetId).slice(0, 30);
    return await Promise.all(
      candidates.map(async (row) => {
        const [client, cabinet] = await Promise.all([
          ctx.db.get(row.clientId),
          ctx.db.get(row.cabinetId),
        ]);
        const clientName = client?.tenantId === tenantId
          ? `${client.name} ${client.family ?? ""}`.replace(/\s+/g, " ").trim()
          : "—";
        return {
          kind: args.kind,
          id: row._id,
          code: row.code,
          meta: "type" in row ? row.type : "TV cable",
          clientName,
          currentCabinetId: row.cabinetId,
          currentCabinetCode: cabinet?.tenantId === tenantId ? cabinet.code : "—",
        };
      }),
    );
  },
});

/** Compact reactive topology alert data; switch records stay server-side. */
export const suspendedSwitchCounts = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return {};
    canViewNetwork(user);
    const counts: Record<string, number> = {};
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    for (const sw of switches) {
      if (sw.status === "suspended") {
        counts[sw.cabinetId] = (counts[sw.cabinetId] ?? 0) + 1;
      }
    }
    return counts;
  },
});

export const createSwitch = mutation({
  args: {
    clientId: v.id("clients"),
    cabinetId: v.id("cabinets"),
    code: v.string(),
    cableCode: v.string(),
    type: v.string(), // canonical label from the tenant's catalog
    billingMode: switchBillingModeValidator,
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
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
    const catalog = await getSwitchTypeCatalog(ctx, tenantId);
    if (!isValidSwitchType(args.type, catalog)) {
      throw new Error("Invalid switch type — add it in Settings → Electricity first");
    }

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("switches")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
      .unique();
    if (dup) throw new Error(`Switch code ${code} already exists`);
    assertValidPricing(args.priceMode ?? "official", args.price, args.percentOf);

    const id = await ctx.db.insert("switches", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      cableCode: args.cableCode.trim().toUpperCase(),
      type: args.type,
      billingMode: args.billingMode,
      price: args.priceMode === "fixed" ? args.price : undefined,
      priceMode: args.priceMode ?? "official",
      percentOf: args.priceMode === "percent" ? args.percentOf : undefined,
      waived: args.waived ?? false,
      status: "active",
    });
    await audit(ctx, {
      tenantId,
      type: "switch.created",
      entity: "switches",
      entityId: id,
      actorId: user._id,
      clientId: args.clientId,
      summary: `Switch ${code} (${args.type}, ${args.billingMode}) added`,
    });
    // Mirror onto the cabinet's history so attaching shows up there too.
    await audit(ctx, {
      tenantId,
      type: "cabinet.switch_attached",
      entity: "cabinets",
      entityId: args.cabinetId,
      actorId: user._id,
      clientId: args.clientId,
      summary: `Switch ${code} (${args.type}) attached`,
    });
    return id;
  },
});

export const updateSwitch = mutation({
  args: {
    id: v.string(),
    cableCode: v.optional(v.string()),
    type: v.optional(v.string()), // canonical label from the tenant's catalog
    billingMode: v.optional(switchBillingModeValidator),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
    clientId: v.optional(v.id("clients")), // re-map to another client
    cabinetId: v.optional(v.id("cabinets")), // re-map to another (electricity) cabinet
    expectedCabinetId: v.optional(v.id("cabinets")), // compare-and-set for transfers
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const switchId = ctx.db.normalizeId("switches", args.id);
    if (!switchId) throw new Error("Switch not found");
    const sw = await ctx.db.get(switchId);
    if (!sw) throw new Error("Switch not found");
    await requireStaff(ctx, sw.tenantId);
    if (args.expectedCabinetId !== undefined && sw.cabinetId !== args.expectedCabinetId) {
      throw new Error("This switch was moved by another operator. Refresh and try again.");
    }
    // Only validate when the type actually changes: editing other fields of
    // a switch whose stored label predates the tenant's catalog must not be
    // blocked (the label keeps displaying; billing resolves it to 0 until
    // the admin re-adds the type or re-maps the switch).
    if (args.type !== undefined && args.type !== sw.type) {
      const catalog = await getSwitchTypeCatalog(ctx, sw.tenantId);
      if (!isValidSwitchType(args.type, catalog)) {
        throw new Error("Invalid switch type — add it in Settings → Electricity first");
      }
    }
    const patch: Partial<typeof sw> = {};
    if (args.cableCode !== undefined) patch.cableCode = args.cableCode.trim().toUpperCase();
    if (args.type !== undefined) patch.type = args.type;
    if (args.billingMode !== undefined) patch.billingMode = args.billingMode;
    const pricingChanged = args.price !== undefined || args.priceMode !== undefined || args.percentOf !== undefined;
    if (pricingChanged) {
      const nextPriceMode = args.priceMode ?? sw.priceMode ?? "official";
      const nextPrice = args.price ?? sw.price;
      const nextPercent = args.percentOf ?? sw.percentOf;
      assertValidPricing(nextPriceMode, nextPrice, nextPercent);
      if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
      if (nextPriceMode === "fixed") {
        if (args.price !== undefined || args.priceMode !== undefined) patch.price = nextPrice;
        patch.percentOf = undefined;
      } else if (nextPriceMode === "percent") {
        if (args.percentOf !== undefined || args.priceMode !== undefined) patch.percentOf = nextPercent;
        patch.price = undefined;
      } else if (args.priceMode !== undefined) {
        patch.price = undefined;
        patch.percentOf = undefined;
      }
    }
    if (args.waived !== undefined) patch.waived = args.waived;
    if (args.status !== undefined) {
      assertStatusTransition(sw.status, args.status);
      patch.status = args.status;
    }
    if (args.clientId !== undefined) {
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== sw.tenantId) {
        throw new Error("Client not found in your tenant");
      }
      patch.clientId = args.clientId;
    }
    if (args.cabinetId !== undefined) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== sw.tenantId) {
        throw new Error("Cabinet not found in your tenant");
      }
      if (cabinet.kind !== "electricity") throw new Error("Switch must attach to an electricity cabinet");
      const client = await ctx.db.get(args.clientId ?? sw.clientId);
      if (!client || client.tenantId !== sw.tenantId) {
        throw new Error("Switch client is no longer valid in this tenant");
      }
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(switchId, patch);

    const changes: string[] = [];
    if (args.status !== undefined && args.status !== sw.status)
      changes.push(`status ${sw.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (sw.waived ?? false))
      changes.push(args.waived ? "waived from billing" : "waiver removed");
    if (args.clientId !== undefined && args.clientId !== sw.clientId)
      changes.push("moved to another client");
    if (args.cabinetId !== undefined && args.cabinetId !== sw.cabinetId)
      changes.push("moved to another cabinet");
    if (args.cableCode !== undefined && args.cableCode.trim().toUpperCase() !== sw.cableCode)
      changes.push(`cable code → ${args.cableCode.trim().toUpperCase()}`);
    if (args.type !== undefined && args.type !== sw.type)
      changes.push(`type ${sw.type} → ${args.type}`);
    if (args.billingMode !== undefined && args.billingMode !== sw.billingMode)
      changes.push(`billing mode → ${args.billingMode}`);
    if (args.price !== undefined && args.price !== sw.price) changes.push("price changed");
    if (args.priceMode !== undefined && args.priceMode !== (sw.priceMode ?? "official"))
      changes.push(`pricing mode → ${args.priceMode}`);
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "switch.updated",
        entity: "switches",
        entityId: args.id,
        actorId: user._id,
        clientId: sw.clientId,
        summary: `Switch ${sw.code}: ${changes.join(", ")}`,
      });
    }
    // Mirror cabinet moves onto both cabinets' histories.
    if (args.cabinetId !== undefined && args.cabinetId !== sw.cabinetId) {
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "cabinet.switch_detached",
        entity: "cabinets",
        entityId: sw.cabinetId,
        actorId: user._id,
        clientId: sw.clientId,
        summary: `Switch ${sw.code} detached`,
      });
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "cabinet.switch_attached",
        entity: "cabinets",
        entityId: args.cabinetId,
        actorId: user._id,
        clientId: patch.clientId ?? sw.clientId,
        summary: `Switch ${sw.code} (${args.type ?? sw.type}) attached`,
      });
    }
    // Mirror client re-maps onto both clients' histories.
    if (args.clientId !== undefined && args.clientId !== sw.clientId) {
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "client.switch_unmapped",
        entity: "clients",
        entityId: sw.clientId,
        actorId: user._id,
        clientId: sw.clientId,
        summary: `Switch ${sw.code} moved to another client`,
      });
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "client.switch_mapped",
        entity: "clients",
        entityId: args.clientId,
        actorId: user._id,
        clientId: args.clientId,
        summary: `Switch ${sw.code} mapped to this client`,
      });
    }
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
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "switch.updated",
        entity: "switches",
        entityId: args.id,
        actorId: user._id,
        clientId: sw.clientId,
        summary: `Switch ${sw.code} archived (has readings; kept for billing history)`,
      });
      await audit(ctx, {
        tenantId: sw.tenantId,
        type: "cabinet.switch_detached",
        entity: "cabinets",
        entityId: sw.cabinetId,
        actorId: user._id,
        clientId: sw.clientId,
        summary: `Switch ${sw.code} archived (detached from billing)`,
      });
      return;
    }
    await audit(ctx, {
      tenantId: sw.tenantId,
      type: "switch.removed",
      entity: "switches",
      entityId: args.id,
      actorId: user._id,
      clientId: sw.clientId,
      summary: `Switch ${sw.code} removed`,
    });
    await audit(ctx, {
      tenantId: sw.tenantId,
      type: "cabinet.switch_detached",
      entity: "cabinets",
      entityId: sw.cabinetId,
      actorId: user._id,
      clientId: sw.clientId,
      summary: `Switch ${sw.code} removed from cabinet`,
    });
    // Preserve prior events as audit records after deleting the device.
    await ctx.db.delete(args.id);
  },
});

/**
 * Delete only this switch's history (its own timeline events). Admin-only.
 * The switch itself is untouched.
 */
export const clearSwitchHistory = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete history");
    }
    const switchId = ctx.db.normalizeId("switches", args.id);
    if (!switchId) return { removed: 0 };
    const sw = await ctx.db.get(switchId);
    if (!sw) return { removed: 0 };
    await requireStaff(ctx, sw.tenantId);
    const events = await ctx.db
      .query("events")
      .withIndex("by_entity", (q) => q.eq("entity", "switches").eq("entityId", switchId))
      .collect();
    for (const e of events) {
      await ctx.db.delete(e._id);
    }
    await audit(ctx, {
      tenantId: sw.tenantId,
      type: "switch.history_cleared",
      entity: "switches",
      entityId: switchId,
      actorId: user._id,
      clientId: sw.clientId,
      summary: `History cleared for switch ${sw.code}; ${events.length} event(s) removed`,
    });
    return { removed: events.length };
  },
});
