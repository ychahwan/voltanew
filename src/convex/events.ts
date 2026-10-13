import { v } from "convex/values";
import { query, mutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireTenantId, requireRole } from "./roles";
import { ROLES } from "./schema";

const MAX_HISTORY_QUERY_LIMIT = 500;
const MAX_HISTORY_ASSETS = 200;
const MAX_EXPANDED_HISTORY_EVENTS = 5_000;
const MAX_HISTORY_DELETE_BATCH = 5_000;
const MAX_HISTORY_DELETE_IDS = 500;

function historyLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_HISTORY_QUERY_LIMIT, Math.max(1, Math.floor(value)));
}

/** Recent events for the tenant, newest first. Reactive: subscribers get live updates. */
export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    // SECURITY: the activity feed contains internal billing/collection
    // summaries — staff only, never customers.
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    const limit = historyLimit(args.limit, 25);
    const events = await ctx.db
      .query("events")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(limit);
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
    const limit = historyLimit(args.limit, 500);
    // Indexed by (tenant, type): a complete price-change history regardless
    // of how much other event traffic the tenant generates.
    const changes = await ctx.db
      .query("events")
      .withIndex("by_tenant_type", (q) =>
        q.eq("tenantId", tenantId).eq("type", "settings.price_changed"),
      )
      .order("desc")
      .take(limit);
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
    if (args.ids.length > MAX_HISTORY_DELETE_IDS) {
      throw new Error(`History deletion accepts at most ${MAX_HISTORY_DELETE_IDS} selected events per request`);
    }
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
          .take(MAX_HISTORY_DELETE_BATCH + 1)
      : await ctx.db
          .query("events")
          .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
          .take(MAX_HISTORY_DELETE_BATCH + 1);
    if (events.length > MAX_HISTORY_DELETE_BATCH) {
      throw new Error(
        `History deletion is limited to ${MAX_HISTORY_DELETE_BATCH} events per request; narrow the event type and retry`,
      );
    }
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
    const limit = historyLimit(args.limit, 100);

    // Verify ownership before any entity or related-asset history query. The
    // final tenant filter remains defense in depth, not a reason to read a
    // guessed foreign resource's event fan-out.
    if (args.entity === "cabinets") {
      const cabinetId = ctx.db.normalizeId("cabinets", args.entityId);
      const cabinet = cabinetId ? await ctx.db.get(cabinetId) : null;
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
    }
    if (args.entity === "clients") {
      const clientId = ctx.db.normalizeId("clients", args.entityId);
      const client = clientId ? await ctx.db.get(clientId) : null;
      if (!client || client.tenantId !== tenantId) return [];
    }

    const collect = async (entity: string, entityId: string, rowLimit = limit) =>
      await ctx.db
        .query("events")
        .withIndex("by_entity", (q) => q.eq("entity", entity).eq("entityId", entityId))
        .order("desc")
        .take(rowLimit);

    // Direct events for the entity itself.
    let raw = await collect(args.entity, args.entityId);

    // Cabinets: also surface current cable/switch history. Bound both fan-out
    // and total event reads so a large cabinet cannot create an unbounded
    // reactive query. Fail visibly rather than returning a misleading partial
    // timeline when the configured single-query budget is exceeded.
    if (args.entity === "cabinets") {
      const cabinetId = ctx.db.normalizeId("cabinets", args.entityId);
      if (cabinetId) {
        const [cables, switches] = await Promise.all([
          ctx.db
            .query("tvCables")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
            .take(MAX_HISTORY_ASSETS + 1),
          ctx.db
            .query("switches")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
            .take(MAX_HISTORY_ASSETS + 1),
        ]);
        if (cables.length > MAX_HISTORY_ASSETS || switches.length > MAX_HISTORY_ASSETS) {
          throw new Error("Cabinet history has too many assets to load safely in one request");
        }
        let scannedEvents = raw.length;
        const appendAssetEvents = async (entity: string, entityId: string) => {
          const remaining = MAX_EXPANDED_HISTORY_EVENTS - scannedEvents;
          const rows = await collect(entity, entityId, Math.min(limit, remaining + 1));
          if (rows.length > remaining) {
            throw new Error("Cabinet history is too large to load safely in one request");
          }
          scannedEvents += rows.length;
          raw.push(...rows);
        };
        for (const item of cables) {
          await appendAssetEvents("tvCables", item._id);
        }
        for (const item of switches) {
          await appendAssetEvents("switches", item._id);
        }
      }
    }

    // Clients: retrieve assigned-asset history directly through the compound
    // index instead of scanning each asset and issuing N+1 event queries.
    // The association prevents prior owners' activity from appearing in the
    // current client's timeline.
    if (args.entity === "clients") {
      const clientId = ctx.db.normalizeId("clients", args.entityId);
      if (clientId) {
        const [cableEvents, switchEvents] = await Promise.all([
          ctx.db.query("events")
            .withIndex("by_client_entity", (q) => q.eq("clientId", clientId).eq("entity", "tvCables"))
            .order("desc")
            .take(limit),
          ctx.db.query("events")
            .withIndex("by_client_entity", (q) => q.eq("clientId", clientId).eq("entity", "switches"))
            .order("desc")
            .take(limit),
        ]);
        raw = [...raw, ...cableEvents, ...switchEvents];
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
