import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import {
  requireStaff,
  requireTenantId,
  canManageNetwork,
  canReportCabinetStatus,
  canViewNetwork,
} from "./roles";
import { ROLES } from "./schema";
import { audit } from "./events";
import { consumeUploadIntent } from "./storageUploads";

const cabinetKind = v.union(v.literal("tv"), v.literal("electricity"));
const cabinetStatus = v.union(
  v.literal("operational"),
  v.literal("maintenance"),
  v.literal("offline"),
);

/**
 * Cabinet dependency data for the Connections tab: every cabinet with its
 * upstream parent and downstream children (fed-by / feeds).
 */
export const connections = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return []; // internal network data
    canViewNetwork(user);
    if (!tenantId) return [];
    const cabinets = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const byId = new Map(cabinets.map((c) => [c._id, c]));
    return cabinets
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((c) => {
        const parent = c.parentCabinetId ? byId.get(c.parentCabinetId) : undefined;
        const children = cabinets.filter((x) => x.parentCabinetId === c._id);
        return {
          _id: c._id,
          code: c.code,
          name: c.name,
          kind: c.kind,
          zone: c.zone,
          status: c.status,
          parentId: c.parentCabinetId ?? null,
          parentCode: parent?.code ?? null,
          parentName: parent?.name ?? null,
          childCount: children.length,
          children: children.map((ch) => ({
            _id: ch._id,
            code: ch.code,
            name: ch.name,
            kind: ch.kind,
            status: ch.status,
          })),
        };
      });
  },
});

export const list = query({
  args: { kind: v.optional(cabinetKind) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return []; // internal network data
    canViewNetwork(user);
    if (!tenantId) return [];
    let cabinets = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    if (args.kind) cabinets = cabinets.filter((c) => c.kind === args.kind);
    return cabinets.sort((a, b) => a.code.localeCompare(b.code));
  },
});

/**
 * Attached-device count per cabinet (cabinetId → n), for the Cabinets table.
 * TV cables count toward their TV cabinet, electricity switches toward their
 * electricity cabinet. Kept as a dedicated query so `list` stays a cheap
 * cabinets-only scan — collecting all cabinets + both device tables in one
 * transaction would exceed Convex's per-query read cap on large datasets.
 *
 * Read budget: one full by_tenant scan of BOTH device tables. Under Convex's
 * 4096-read cap this comfortably covers ~2000 cables + ~2000 switches per
 * tenant (current demo scale); a much larger tenant should switch to chunked
 * pagination or maintained counters instead of extending this scan.
 */
export const deviceCounts = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    const counts: Record<string, number> = {};
    if (user.role === ROLES.CUSTOMER) return counts; // internal network data
    canViewNetwork(user);
    if (!tenantId) return counts;
    for (const c of await ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect()) {
      counts[c.cabinetId] = (counts[c.cabinetId] ?? 0) + 1;
    }
    for (const s of await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect()) {
      counts[s.cabinetId] = (counts[s.cabinetId] ?? 0) + 1;
    }
    return counts;
  },
});

export const get = query({
  args: { id: v.id("cabinets") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null; // internal network data
    canViewNetwork(user);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet || cabinet.tenantId !== tenantId) return null;
    return cabinet;
  },
});

/**
 * Cabinet detail: everything related — cables/switches with their clients,
 * latest reading per switch, uploads, and aggregate counts.
 */
export const detail = query({
  // Keep the route value as a string at this seam so malformed URLs can
  // resolve to the not-found state instead of failing Convex argument
  // validation before the page can render it.
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null; // internal network data
    canViewNetwork(user);
    if (!tenantId) return null;
    const cabinetId = ctx.db.normalizeId("cabinets", args.id);
    if (!cabinetId) return null;
    const cabinet = await ctx.db.get(cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) return null;

    const [cables, switches, uploads] = await Promise.all([
      ctx.db.query("tvCables").withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id)).collect(),
      ctx.db.query("switches").withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id)).collect(),
      ctx.db.query("uploads").withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id)).collect(),
    ]);

    const clientIds = new Set([...cables.map((c) => c.clientId), ...switches.map((s) => s.clientId)]);
    const clients = await Promise.all([...clientIds].map((clientId) => ctx.db.get(clientId)));
    const clientsById = new Map(
      clients.flatMap((client) =>
        client && client.tenantId === tenantId ? [[client._id, client] as const] : [],
      ),
    );
    const clientName = (id: (typeof cables)[number]["clientId"]) => {
      const c = clientsById.get(id);
      return c ? `${c.name} ${c.family ?? ""}`.replace(/\s+/g, " ").trim() : "—";
    };
    const clientCode = (id: (typeof cables)[number]["clientId"]) => clientsById.get(id)?.code ?? "";

    const switchRows = await Promise.all(
      switches
        .sort((a, b) => a.code.localeCompare(b.code))
        .map(async (sw) => {
          const last = await ctx.db
            .query("readings")
            .withIndex("by_switch_period", (q) => q.eq("switchId", sw._id))
            .order("desc")
            .first();
          return {
            _id: sw._id,
            code: sw.code,
            type: sw.type,
            billingMode: sw.billingMode,
            cableCode: sw.cableCode,
            status: sw.status,
            waived: sw.waived,
            clientId: sw.clientId,
            clientName: clientName(sw.clientId),
            clientCode: clientCode(sw.clientId),
            latestReading: last
              ? { year: last.year, month: last.month, currValue: last.currValue, kwh: last.kwh, via: last.via ?? "manual" }
              : null,
          };
        }),
    );

    const cableRows = cables
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((c) => ({
        _id: c._id,
        code: c.code,
        price: c.price,
        status: c.status,
        waived: c.waived,
        clientId: c.clientId,
        clientName: clientName(c.clientId),
        clientCode: clientCode(c.clientId),
      }));

    const uploadRows = await Promise.all(
      uploads
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map(async (u) => ({
          _id: u._id,
          year: u.year,
          month: u.month,
          status: u.status,
          readingsCreated: u.readingsCreated,
          error: u.error,
          createdAt: u.createdAt,
          imageUrl: await ctx.storage.getUrl(u.storageId),
        })),
    );

    return {
      cabinet: {
        ...cabinet,
        photoUrl: cabinet.photoStorageId
          ? await ctx.storage.getUrl(cabinet.photoStorageId)
          : null,
      },
      cables: cableRows,
      switches: switchRows,
      uploads: uploadRows,
      counts: {
        cables: cableRows.length,
        switches: switchRows.length,
        clients: new Set([...cables.map((c) => c.clientId), ...switches.map((s) => s.clientId)]).size,
      },
    };
  },
});

export const create = mutation({
  args: {
    kind: cabinetKind,
    name: v.string(),
    code: v.string(),
    location: v.string(),
    zone: v.optional(v.string()),
    parentCabinetId: v.optional(v.id("cabinets")),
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

    // Upstream cabinet is optional (grid-fed roots have none); when given it
    // must exist inside the same tenant.
    if (args.parentCabinetId) {
      const parent = await ctx.db.get(args.parentCabinetId);
      if (!parent || parent.tenantId !== tenantId) {
        throw new Error("Upstream cabinet not found in your tenant");
      }
    }

    const id = await ctx.db.insert("cabinets", {
      tenantId,
      kind: args.kind,
      name: args.name.trim(),
      code,
      location: args.location.trim(),
      zone: args.zone?.trim() || undefined,
      parentCabinetId: args.parentCabinetId,
      gpsLat: args.gpsLat,
      gpsLng: args.gpsLng,
      status: args.status ?? "operational",
    });
    await audit(ctx, {
      tenantId,
      type: "cabinet.created",
      entity: "cabinets",
      entityId: id,
      actorId: user._id,
      summary: `Cabinet ${code} (${args.kind}) created at ${args.location.trim()}${args.zone ? ` — ${args.zone.trim()}` : ""}`,
    });
    return id;
  },
});

/**
 * Attach (or replace) the cabinet photo. The browser uploads the file directly
 * to Convex storage first, then calls this with the storage id.
 */
export const setPhoto = mutation({
  args: {
    id: v.id("cabinets"),
    storageId: v.string(),
    uploadIntentId: v.id("uploadIntents"),
    mimeType: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    canManageNetwork(user);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) throw new Error("Cabinet not found");
    await requireStaff(ctx, cabinet.tenantId);
    const storageId = ctx.db.system.normalizeId("_storage", args.storageId);
    if (!storageId) throw new Error("Uploaded image not found");
    await consumeUploadIntent(ctx, {
      intentId: args.uploadIntentId,
      storageId,
      tenantId: cabinet.tenantId,
      userId: user._id,
      kind: "cabinetPhoto",
      ...(args.mimeType ? { mimeType: args.mimeType } : {}),
    });

    await ctx.db.patch(args.id, { photoStorageId: storageId });
    await audit(ctx, {
      tenantId: cabinet.tenantId,
      type: "cabinet.photo_set",
      entity: "cabinets",
      entityId: args.id,
      actorId: user._id,
      summary: `Photo updated for cabinet ${cabinet.code}`,
    });
    void args.mimeType;
  },
});

/** Remove the cabinet photo (keeps the stored blob for audit purposes). */
export const clearPhoto = mutation({
  args: { id: v.id("cabinets") },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    canManageNetwork(user);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) throw new Error("Cabinet not found");
    await requireStaff(ctx, cabinet.tenantId);
    if (!cabinet.photoStorageId) return;

    await ctx.db.patch(args.id, { photoStorageId: undefined });
    await audit(ctx, {
      tenantId: cabinet.tenantId,
      type: "cabinet.photo_cleared",
      entity: "cabinets",
      entityId: args.id,
      actorId: user._id,
      summary: `Photo removed from cabinet ${cabinet.code}`,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("cabinets"),
    name: v.optional(v.string()),
    location: v.optional(v.string()),
    zone: v.optional(v.string()),
    /** null clears the upstream connection; undefined leaves it untouched */
    parentCabinetId: v.optional(v.union(v.id("cabinets"), v.null())),
    gpsLat: v.optional(v.number()),
    gpsLng: v.optional(v.number()),
    status: v.optional(cabinetStatus),
  },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    // Field operators may report the cabinet's operational status (their
    // core field duty) but not edit any other field.
    const othersEmpty =
      args.name === undefined &&
      args.location === undefined &&
      args.zone === undefined &&
      args.parentCabinetId === undefined &&
      args.gpsLat === undefined &&
      args.gpsLng === undefined;
    if (othersEmpty && args.status !== undefined) canReportCabinetStatus(user);
    else canManageNetwork(user);
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) throw new Error("Cabinet not found");
    await requireStaff(ctx, cabinet.tenantId);

    const patch: Partial<typeof cabinet> = {};
    if (args.name !== undefined) patch.name = args.name.trim();
    if (args.location !== undefined) patch.location = args.location.trim();
    if (args.zone !== undefined) patch.zone = args.zone.trim() || undefined;
    if (args.gpsLat !== undefined) patch.gpsLat = args.gpsLat;
    if (args.gpsLng !== undefined) patch.gpsLng = args.gpsLng;
    if (args.status !== undefined) patch.status = args.status;
    if (args.parentCabinetId !== undefined) {
      if (args.parentCabinetId === args.id) {
        throw new Error("A cabinet cannot be connected to itself");
      }
      if (args.parentCabinetId !== null) {
        // Walk up the chain from the new parent; if we reach this cabinet,
        // connecting would create a cycle.
        let cursor: typeof cabinet | null = await ctx.db.get(args.parentCabinetId);
        if (!cursor || cursor.tenantId !== cabinet.tenantId) {
          throw new Error("Parent cabinet not found in your tenant");
        }
        let depth = 0;
        while (cursor?.parentCabinetId && depth < 50) {
          if (cursor.parentCabinetId === args.id) {
            throw new Error("Connecting these cabinets would create a circular dependency");
          }
          cursor = await ctx.db.get(cursor.parentCabinetId);
          depth++;
        }
      }
      patch.parentCabinetId = args.parentCabinetId ?? undefined;
    }
    await ctx.db.patch(args.id, patch);

    const changes: string[] = [];
    if (args.name !== undefined && args.name.trim() !== cabinet.name)
      changes.push(`renamed "${cabinet.name}" → "${args.name.trim()}"`);
    if (args.location !== undefined && args.location.trim() !== cabinet.location)
      changes.push(`location → "${args.location.trim()}"`);
    if (args.zone !== undefined && (args.zone.trim() || undefined) !== cabinet.zone)
      changes.push(`zone → "${args.zone.trim() || "—"}"`);
    if (args.parentCabinetId !== undefined && args.parentCabinetId !== cabinet.parentCabinetId)
      changes.push("upstream connection changed");
    if (args.status !== undefined && args.status !== cabinet.status)
      changes.push(`status ${cabinet.status} → ${args.status}`);
    if (args.gpsLat !== undefined && args.gpsLat !== cabinet.gpsLat)
      changes.push("GPS updated");
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: cabinet.tenantId,
        type: "cabinet.updated",
        entity: "cabinets",
        entityId: args.id,
        actorId: user._id,
        summary: `Cabinet ${cabinet.code}: ${changes.join(", ")}`,
      });
    }
  },
});

/** Internal: create a cabinet without permission checks (demo seeding). */
export const createInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    kind: cabinetKind,
    name: v.string(),
    code: v.string(),
    location: v.string(),
    zone: v.optional(v.string()),
    gpsLat: v.optional(v.number()),
    gpsLng: v.optional(v.number()),
    status: v.optional(cabinetStatus),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("cabinets", {
      tenantId: args.tenantId,
      kind: args.kind,
      name: args.name,
      code: args.code.toUpperCase(),
      location: args.location,
      zone: args.zone,
      gpsLat: args.gpsLat,
      gpsLng: args.gpsLng,
      status: args.status ?? "operational",
    });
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
    await audit(ctx, {
      tenantId: cabinet.tenantId,
      type: "cabinet.removed",
      entity: "cabinets",
      entityId: args.id,
      actorId: user._id,
      summary: `Cabinet ${cabinet.code} (${cabinet.name}) removed`,
    });
    // Keep prior history and the removal event as audit records.
    await ctx.db.delete(args.id);
  },
});

/**
 * Delete only this cabinet's history (its own timeline events). Admin-only:
 * the audit log drives compliance, so operators can't wipe it. The cabinet
 * itself is untouched.
 */
export const clearHistory = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    if (user.role !== ROLES.TENANT_ADMIN && user.role !== ROLES.PLATFORM_ADMIN) {
      throw new Error("Forbidden: only admins can delete history");
    }
    const cabinetId = ctx.db.normalizeId("cabinets", args.id);
    if (!cabinetId) return { removed: 0 };
    const cabinet = await ctx.db.get(cabinetId);
    if (!cabinet) return { removed: 0 };
    await requireStaff(ctx, cabinet.tenantId);
    // Purge the ENTIRE visible timeline, mirroring events.forEntity's
    // expansion: the cabinet's own events plus the events of every cable and
    // switch currently attached. Deleting only entity="cabinets" rows left
    // child-item events in place, so the timeline appeared unchanged.
    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
      .collect();
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
      .collect();
    const entitySets: { entity: string; ids: string[] }[] = [
      { entity: "cabinets", ids: [cabinetId] },
      { entity: "tvCables", ids: cables.map((c) => c._id) },
      { entity: "switches", ids: switches.map((s) => s._id) },
    ];
    let removed = 0;
    for (const { entity, ids } of entitySets) {
      for (const id of ids) {
        const events = await ctx.db
          .query("events")
          .withIndex("by_entity", (q) => q.eq("entity", entity).eq("entityId", id))
          .collect();
        for (const e of events) {
          await ctx.db.delete(e._id);
          removed += 1;
        }
      }
    }
    await audit(ctx, {
      tenantId: cabinet.tenantId,
      type: "cabinet.history_cleared",
      entity: "cabinets",
      entityId: cabinetId,
      actorId: user._id,
      summary: `History cleared for cabinet ${cabinet.code}; ${removed} event(s) removed`,
    });
    return { removed };
  },
});
