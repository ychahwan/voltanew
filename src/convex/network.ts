import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import { requireTenantId, requireUser, canManageNetwork, requireStaff } from "./roles";
import { ROLES, switchBillingModeValidator } from "./schema";
import { audit } from "./events";
import { switchTypeLabel } from "../lib/switch-types";
import type { SwitchTypeDef } from "../lib/switch-types";

/**
 * The tenant's switch-type catalog (settings.switchTypes). No default: a
 * tenant without a catalog simply has no selectable switch types until the
 * admin defines them in Settings → Electricity.
 */
async function getSwitchTypeCatalog(
  ctx: { db: any },
  tenantId: string,
): Promise<SwitchTypeDef[]> {
  const s = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q: any) => q.eq("tenantId", tenantId))
    .unique();
  return (s?.switchTypes as SwitchTypeDef[] | undefined) ?? [];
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
      if (!client || client.userId !== user._id) return [];
      return await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: same tenant guard as listSwitches (cable codes/prices are
      // tenant-private).
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      return await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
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

const priceModeValidator = v.union(
  v.literal("official"),
  v.literal("fixed"),
  v.literal("percent"),
);

function validPercent(n: number | undefined): boolean {
  return n !== undefined && Number.isInteger(n) && n > 0 && n <= 1000;
}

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

    if (args.priceMode === "percent" && !validPercent(args.percentOf)) {
      throw new Error("Percent must be a whole number between 1 and 1000");
    }
    if (args.priceMode === "fixed" && (args.price === undefined || !Number.isInteger(args.price) || args.price < 0)) {
      throw new Error("Fixed price override requires a non-negative integer amount in cents");
    }

    const id = await ctx.db.insert("tvCables", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      price: args.price,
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
    id: v.id("tvCables"),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"), v.literal("archived"))),
    clientId: v.optional(v.id("clients")), // re-map to another client
    cabinetId: v.optional(v.id("cabinets")), // re-map to another (TV) cabinet
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const { tenantId } = await requireTenantId(ctx);
    const cable = await ctx.db.get(args.id);
    if (!cable) throw new Error("TV cable not found");
    await requireStaff(ctx, cable.tenantId);
    const patch: Partial<typeof cable> = {};
    if (args.price !== undefined) patch.price = args.price;
    if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
    if (args.percentOf !== undefined) {
      if (!validPercent(args.percentOf)) {
        throw new Error("Percent must be a whole number between 1 and 1000");
      }
      patch.percentOf = args.percentOf;
    }
    if (args.waived !== undefined) patch.waived = args.waived;
    if (args.status !== undefined) patch.status = args.status;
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
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(args.id, patch);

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
  args: { id: v.id("switches") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    if (!tenantId) return null;
    const sw = await ctx.db.get(args.id);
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
      if (!client || client.userId !== user._id) return [];
      return await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: staff may only query their own tenant's client — without
      // this, any staff member could list another tenant's switches (meter
      // codes, prices, waived flags) by passing foreign client ids.
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      return await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .collect();
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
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
    if (args.priceMode === "percent" && !validPercent(args.percentOf)) {
      throw new Error("Percent must be a whole number between 1 and 1000");
    }
    if (args.priceMode === "fixed" && (args.price === undefined || !Number.isInteger(args.price) || args.price < 0)) {
      throw new Error("Fixed price override requires a non-negative integer amount in cents");
    }

    const id = await ctx.db.insert("switches", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      cableCode: args.cableCode.trim().toUpperCase(),
      type: args.type,
      billingMode: args.billingMode,
      price: args.price,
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
    id: v.id("switches"),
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
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageNetwork(user);
    const sw = await ctx.db.get(args.id);
    if (!sw) throw new Error("Switch not found");
    await requireStaff(ctx, sw.tenantId);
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
    if (args.price !== undefined) patch.price = args.price;
    if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
    if (args.percentOf !== undefined) {
      if (!validPercent(args.percentOf)) {
        throw new Error("Percent must be a whole number between 1 and 1000");
      }
      patch.percentOf = args.percentOf;
    }
    if (args.waived !== undefined) patch.waived = args.waived;
    if (args.status !== undefined) patch.status = args.status;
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
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(args.id, patch);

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
    await ctx.db.delete(args.id);
  },
});
