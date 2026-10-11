import { v } from "convex/values";
import { query, mutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireTenantId, requireRole } from "./roles";
import { ROLES } from "./schema";

/** Recent events for the tenant, newest first. Reactive: subscribers get live updates. */
export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    // SECURITY: the activity feed contains internal billing/collection
    // summaries — staff only, never customers.
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    const events = await ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(args.limit ?? 25);
    return events;
  },
});

/**
 * Settings price-change history for the admin History page: every recorded
 * change of price per kWh, USD→LBP rate, TVA rate and fixed cost per switch.
 * Newest first.
 */
export const settingsChanges = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) return [];
    if (!tenantId) return [];
    // Indexed by (tenant, type): a complete price-change history regardless
    // of how much other event traffic the tenant generates.
    const changes = await ctx.db
      .query("events")
      .withIndex("by_tenant_type", (q) =>
        q.eq("tenantId", tenantId).eq("type", "settings.price_changed"),
      )
      .order("desc")
      .take(args.limit ?? 500);
    return Promise.all(
      changes.map(async (e) => {
        const actor = e.actorId ? await ctx.db.get(e.actorId) : null;
        return {
          _id: e._id,
          at: e.at,
          summary: e.summary ?? "",
          actorName: actor?.name ?? actor?.phone ?? null,
        };
      }),
    );
  },
});

/**
 * Delete selected history events (admin only). Every id is verified to
 * belong to the caller's tenant before deletion.
 */
export const removeMany = mutation({
  args: { ids: v.array(v.id("events")) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
    if (!tenantId) throw new Error("No tenant assigned");
    let removed = 0;
    for (const id of args.ids) {
      const e = await ctx.db.get(id);
      if (!e || e.tenantId !== tenantId) continue;
      await ctx.db.delete(id);
      removed++;
    }
    return { removed };
  },
});

/**
 * Delete history events in bulk (admin only), filtered by event type —
 * e.g. wipe the whole price-change history. When `type` is omitted, ALL
 * events of the tenant are removed (the audit log itself is not protected
 * beyond the admin gate, per product request).
 */
export const removeAll = mutation({
  args: { type: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
    if (!tenantId) throw new Error("No tenant assigned");
    const eventType = args.type;
    const events = eventType
      ? await ctx.db
          .query("events")
          .withIndex("by_tenant_type", (q) =>
            q.eq("tenantId", tenantId).eq("type", eventType),
          )
          .collect()
      : await ctx.db
          .query("events")
          .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
          .collect();
    for (const e of events) {
      await ctx.db.delete(e._id);
    }
    return { removed: events.length };
  },
});

/** Audit-log entry for one entity (cabinet, client, switch, cable, bill…). */
export const forEntity = query({
  args: {
    entity: v.string(),
    entityId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    const limit = args.limit ?? 100;

    const collect = async (entity: string, entityId: string) =>
      await ctx.db
        .query("events")
        .withIndex("by_entity", (q) => q.eq("entity", entity).eq("entityId", entityId))
        .order("desc")
        .take(limit);

    // Direct events for the entity itself.
    let raw = await collect(args.entity, args.entityId);

    // Cabinets: also surface the history of every cable/switch currently
    // attached to this cabinet, so attaching/renumbering/waiving items shows
    // up in the cabinet's timeline (retroactively — no data migration needed).
    if (args.entity === "cabinets") {
      const cabinetId = ctx.db.normalizeId("cabinets", args.entityId);
      if (cabinetId) {
        const cables = await ctx.db
          .query("tvCables")
          .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
          .collect();
        const switches = await ctx.db
          .query("switches")
          .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
          .collect();
        const itemEvents = [];
        for (const item of cables) {
          itemEvents.push(...(await collect("tvCables", item._id)));
        }
        for (const item of switches) {
          itemEvents.push(...(await collect("switches", item._id)));
        }
        raw = [...raw, ...itemEvents];
      }
    }

    // Clients: same idea — include the history of the cables/switches this
    // client currently owns (status changes, re-maps, waivers, pricing…).
    if (args.entity === "clients") {
      const clientId = ctx.db.normalizeId("clients", args.entityId);
      if (clientId) {
        const cables = await ctx.db
          .query("tvCables")
          .withIndex("by_client", (q) => q.eq("clientId", clientId))
          .collect();
        const switches = await ctx.db
          .query("switches")
          .withIndex("by_client", (q) => q.eq("clientId", clientId))
          .collect();
        const itemEvents = [];
        for (const item of cables) {
          itemEvents.push(...(await collect("tvCables", item._id)));
        }
        for (const item of switches) {
          itemEvents.push(...(await collect("switches", item._id)));
        }
        raw = [...raw, ...itemEvents];
      }
    }

    // SECURITY: events are fetched by (entity, entityId) with no tenant in
    // the index key, and the cabinet/client expansion branches also read
    // items by bare id — a guessed foreign id could surface another tenant's
    // audit trail. Filter every collected event to the caller's tenant.
    raw = raw.filter((e) => e.tenantId === tenantId);
    raw.sort((a, b) => b.at - a.at);
    const events = raw.slice(0, limit);

    // Enrich with the actor's display name for the timeline UI.
    return Promise.all(
      events.map(async (e) => {
        const actor = e.actorId ? await ctx.db.get(e.actorId) : null;
        return {
          ...e,
          actorName: actor?.name ?? actor?.phone ?? null,
        };
      }),
    );
  },
});

/**
 * Audit helper — call inside any mutation right after the change. Never
 * throws: history recording must not break the user's operation.
 */
export async function audit(
  ctx: MutationCtx,
  opts: {
    tenantId: Id<"tenants">;
    type: string; // e.g. "cabinet.status_changed"
    entity: string; // table name, e.g. "cabinets"
    entityId: string;
    actorId?: Id<"users"> | null;
    clientId?: Id<"clients"> | null;
    summary: string;
  },
) {
  await ctx.db.insert("events", {
    tenantId: opts.tenantId,
    type: opts.type,
    entity: opts.entity,
    entityId: opts.entityId,
    actorId: opts.actorId ?? undefined,
    clientId: opts.clientId ?? undefined,
    at: Date.now(),
    summary: opts.summary,
  });
}
