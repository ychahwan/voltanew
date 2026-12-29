import { v } from "convex/values";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { query, mutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  canManageClients,
  canViewNetwork,
  requireTenantId,
  requireRole,
} from "./roles";
import { ROLES } from "./schema";

const MAX_HISTORY_QUERY_LIMIT = 500;
const MAX_HISTORY_ASSETS = 200;
const MAX_EXPANDED_HISTORY_EVENTS = 5_000;
const MAX_HISTORY_DELETE_BATCH = 5_000;
const MAX_HISTORY_DELETE_IDS = 500;
const SETTINGS_HISTORY_PAGE_SIZE = 50;

type EventInput = {
  tenantId: Id<"tenants">;
  type: string;
  entity: string;
  entityId: string;
  clientId?: Id<"clients">;
  actorId?: Id<"users">;
  at: number;
  summary?: string;
};

/** The single write gate for every event row; absent platform setting means on. */
export async function writeEvent(ctx: MutationCtx, event: EventInput) {
  const settings = await ctx.db
    .query("platformSettings")
    .withIndex("by_key", (q) => q.eq("key", "global"))
    .first();
  if (settings?.eventsEnabled === false) return;
  await ctx.db.insert("events", event);
}

function historyLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_HISTORY_QUERY_LIMIT, Math.max(1, Math.floor(value)));
}

/** Recent events for the tenant, newest first. Reactive: subscribers get live updates. */
export const recent = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    // Activity can contain customer identities, collection details and account
    // administration summaries. Match the admin-only History route instead of
    // treating every authenticated staff role as an audit-log reader.
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      return [];
    }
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
        // The event is tenant-scoped, but a stale/corrupt actor reference
        // must not turn this feed into a cross-tenant identity lookup.
        actorName:
          actor?.tenantId === tenantId
            ? actor.name ?? actor.phone ?? null
            : null,
        };
      }),
    );
  },
});

const settingsChangePageItemValidator = v.object({
  _id: v.id("events"),
  _creationTime: v.number(),
  at: v.number(),
  summary: v.string(),
  actorName: v.union(v.string(), v.null()),
});

/** Cursor-paginated settings audit history for large tenants. */
export const settingsChangesPage = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(settingsChangePageItemValidator),
  handler: async (ctx, { paginationOpts }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
    const page = await ctx.db
      .query("events")
      .withIndex("by_tenant_type", (q) =>
        q.eq("tenantId", tenantId).eq("type", "settings.price_changed"),
      )
      .order("desc")
      .paginate({
        ...paginationOpts,
        numItems: Math.max(1, Math.min(paginationOpts.numItems, SETTINGS_HISTORY_PAGE_SIZE)),
      });
    const rows = await Promise.all(page.page.map(async (event) => {
      const actor = event.actorId ? await ctx.db.get(event.actorId) : null;
      return {
        _id: event._id,
        _creationTime: event._creationTime,
        at: event.at,
        summary: event.summary ?? "",
        actorName: actor?.tenantId === tenantId ? actor.name ?? actor.phone ?? null : null,
      };
    }));
    return { ...page, page: rows };
  },
});

/** Exact total for the History page's settings-price-change feed when bounded. */
export const settingsChangesCount = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) return null;
    if (!tenantId) return null;
    const events = await ctx.db.query("events")
      .withIndex("by_tenant_type", (q) =>
        q.eq("tenantId", tenantId).eq("type", "settings.price_changed"),
      )
      .take(5_001);
    return events.length <= 5_000 ? { totalRecordCount: events.length } : null;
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
    entity: v.union(
      v.literal("cabinets"),
      v.literal("clients"),
      v.literal("switches"),
      v.literal("tvCables"),
      v.literal("internetCables"),
    ),
    entityId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    if (args.entity === "clients") canManageClients(user);
    else canViewNetwork(user);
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
    if (args.entity === "switches") {
      const switchId = ctx.db.normalizeId("switches", args.entityId);
      const device = switchId ? await ctx.db.get(switchId) : null;
      if (!device || device.tenantId !== tenantId) return [];
    }
    if (args.entity === "tvCables") {
      const cableId = ctx.db.normalizeId("tvCables", args.entityId);
      const cable = cableId ? await ctx.db.get(cableId) : null;
      if (!cable || cable.tenantId !== tenantId) return [];
    }
    if (args.entity === "internetCables") {
      const cableId = ctx.db.normalizeId("internetCables", args.entityId);
      const cable = cableId ? await ctx.db.get(cableId) : null;
      if (!cable || cable.tenantId !== tenantId) return [];
    }

    const collect = async (entity: string, entityId: string, rowLimit = limit) =>
      await ctx.db
        .query("events")
        .withIndex("by_tenant_entity_entityId", (q) =>
          q.eq("tenantId", tenantId).eq("entity", entity).eq("entityId", entityId),
        )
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
            .withIndex("by_tenant_client_entity", (q) =>
              q.eq("tenantId", tenantId).eq("clientId", clientId).eq("entity", "tvCables"),
            )
            .order("desc")
            .take(limit),
          ctx.db.query("events")
            .withIndex("by_tenant_client_entity", (q) =>
              q.eq("tenantId", tenantId).eq("clientId", clientId).eq("entity", "switches"),
            )
            .order("desc")
            .take(limit),
        ]);
        raw = [...raw, ...cableEvents, ...switchEvents];
      }
    }

    // Defense in depth: every event range is tenant-indexed before this
    // response filter, which also protects against inconsistent legacy rows.
    raw = raw.filter((e) => e.tenantId === tenantId);
    raw.sort((a, b) => b.at - a.at);
    const events = raw.slice(0, limit);

    // Enrich with the actor's display name for the timeline UI.
    return Promise.all(
      events.map(async (e) => {
        const actor = e.actorId ? await ctx.db.get(e.actorId) : null;
        return {
          ...e,
          actorName:
            actor?.tenantId === tenantId
              ? actor.name ?? actor.phone ?? null
              : null,
        };
      }),
    );
  },
});

/**
 * Insert an audit event in the same Convex transaction as the domain change.
 * If the event cannot be stored, the mutation fails atomically rather than
 * committing a financial change without its audit record.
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
  await writeEvent(ctx, {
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
