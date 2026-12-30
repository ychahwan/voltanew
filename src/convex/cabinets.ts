import { v } from "convex/values";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { query, type QueryCtx } from "./_generated/server";
import {
  mutation as aggregateMutation,
  internalMutation as aggregateInternalMutation,
} from "./overviewAggregates";
import { mutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireStaff,
  requireTenantId,
  canManageNetwork,
  canReportCabinetStatus,
  canViewNetwork,
} from "./roles";
import { ROLES } from "./schema";
import { audit } from "./events";
import { consumeUploadIntent, getVerifiedStorageUrl } from "./storageUploads";
import { parseSwitchTypeLabel } from "../lib/switch-types";

const cabinetKind = v.union(
  v.literal("tv"),
  v.literal("electricity"),
  v.literal("internet"),
);
const cabinetStatus = v.union(
  v.literal("operational"),
  v.literal("maintenance"),
  v.literal("offline"),
);
const MAX_LEGACY_CABINET_ROWS = 1_000;
const MAX_LEGACY_DEVICE_ROWS = 2_000;
const CABINET_DIRECTORY_PAGE_SIZE = 100;
const CABINET_DEVICE_COUNT_LIMIT = 200;
const CABINET_DEVICE_SORT_LIMIT = 3_500;
const TOPOLOGY_STATS_PAGE_SIZE = 8;
const TOPOLOGY_ASSET_LIMIT = 100;
const cabinetTopologyRowValidator = v.object({
  _id: v.id("cabinets"),
  _creationTime: v.number(),
  kind: cabinetKind,
  name: v.string(),
  code: v.string(),
  location: v.string(),
  zone: v.optional(v.string()),
  parentCabinetId: v.optional(v.id("cabinets")),
  gpsLat: v.optional(v.number()),
  gpsLng: v.optional(v.number()),
  status: cabinetStatus,
});

async function getVisibleCabinet(
  ctx: QueryCtx,
  cabinetId: Id<"cabinets">,
): Promise<{ tenantId: Id<"tenants">; cabinet: Doc<"cabinets"> } | null> {
  const { tenantId, user } = await requireTenantId(ctx);
  if (user.role === ROLES.CUSTOMER || !tenantId) return null;
  canViewNetwork(user);
  const cabinet = await ctx.db.get(cabinetId);
  if (!cabinet || cabinet.tenantId !== tenantId) return null;
  return { tenantId, cabinet };
}

/**
 * Compatibility cabinet dependency data. Current UI uses the paginated
 * topologyPage endpoint; this one-shot endpoint is limited to 1,000 rows.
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
      .take(MAX_LEGACY_CABINET_ROWS + 1);
    if (cabinets.length > MAX_LEGACY_CABINET_ROWS) {
      throw new Error(
        "Cabinet connections exceed the safe 1,000-row limit; use topologyPage",
      );
    }
    const byId = new Map(cabinets.map((c) => [c._id, c]));
    return cabinets
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((c) => {
        const parent = c.parentCabinetId
          ? byId.get(c.parentCabinetId)
          : undefined;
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
    const cabinets = await ctx.db
      .query("cabinets")
      .withIndex(args.kind ? "by_tenant_kind_code" : "by_tenant_code", (q) => {
        const tenantRange = q.eq("tenantId", tenantId);
        return args.kind ? tenantRange.eq("kind", args.kind) : tenantRange;
      })
      .take(MAX_LEGACY_CABINET_ROWS + 1);
    if (cabinets.length > MAX_LEGACY_CABINET_ROWS) {
      throw new Error(
        "This legacy cabinet list exceeds its safe 1,000-row limit; use topologyPage or indexed search",
      );
    }
    return cabinets;
  },
});

/** Bounded tenant-scoped cabinet picker; searches names and code fragments. */
export const searchOptions = query({
  args: {
    q: v.string(),
    kind: v.optional(cabinetKind),
    selectedId: v.optional(v.id("cabinets")),
  },
  handler: async (ctx, { q, kind, selectedId }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    canViewNetwork(user);

    const selected = selectedId ? await ctx.db.get(selectedId) : null;
    const selectedRow =
      selected &&
      selected.tenantId === tenantId &&
      (!kind || selected.kind === kind)
        ? selected
        : null;
    const prefix = q.trim().toUpperCase();
    if (prefix.length < 2 || prefix.length > 100) {
      return selectedRow
        ? [
            {
              _id: selectedRow._id,
              code: selectedRow.code,
              name: selectedRow.name,
              kind: selectedRow.kind,
              zone: selectedRow.zone,
              location: selectedRow.location,
            },
          ]
        : [];
    }
    const isCodeQuery = /^[A-Z0-9-]+$/.test(prefix);
    const [codeMatches, nameMatches] = await Promise.all([
      isCodeQuery
        ? prefix.includes("-")
          ? ctx.db
              .query("cabinets")
              .withIndex(
                kind ? "by_tenant_kind_code" : "by_tenant_code",
                (range) => {
                  const tenantRange = range.eq("tenantId", tenantId);
                  const kindRange = kind
                    ? tenantRange.eq("kind", kind)
                    : tenantRange;
                  return kindRange
                    .gte("code", prefix)
                    .lt("code", `${prefix}${String.fromCharCode(0xffff)}`);
                },
              )
              .take(20)
          : ctx.db
              .query("cabinets")
              .withSearchIndex("search_code", (range) => {
                let query = range
                  .search("code", prefix)
                  .eq("tenantId", tenantId);
                if (kind) query = query.eq("kind", kind);
                return query;
              })
              .take(20)
        : Promise.resolve([]),
      ctx.db
        .query("cabinets")
        .withSearchIndex("search_name", (range) => {
          let query = range.search("name", q.trim()).eq("tenantId", tenantId);
          if (kind) query = query.eq("kind", kind);
          return query;
        })
        .take(20),
    ]);
    const byId = new Map(
      [...(selectedRow ? [selectedRow] : []), ...codeMatches, ...nameMatches]
        .filter(
          (cabinet) =>
            cabinet.tenantId === tenantId && (!kind || cabinet.kind === kind),
        )
        .map((cabinet) => [cabinet._id, cabinet] as const),
    );
    return [...byId.values()]
      .slice(0, 20)
      .map(({ _id, code, name, kind: cabinetKind, zone, location }) => ({
        _id,
        code,
        name,
        kind: cabinetKind,
        zone,
        location,
      }));
  },
});

const cabinetDirectoryRowValidator = v.object({
  _id: v.id("cabinets"),
  _creationTime: v.number(),
  tenantId: v.id("tenants"),
  kind: cabinetKind,
  name: v.string(),
  code: v.string(),
  location: v.string(),
  zone: v.optional(v.string()),
  parentCabinetId: v.optional(v.id("cabinets")),
  gpsLat: v.optional(v.number()),
  gpsLng: v.optional(v.number()),
  status: cabinetStatus,
  photoStorageId: v.optional(v.id("_storage")),
  deviceCount: v.union(v.number(), v.null()),
  deviceCountExact: v.boolean(),
  deviceCountAvailable: v.boolean(),
});

/** Paginated Cabinets screen source with bounded per-cabinet device counts. */
export const directoryPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    kind: v.optional(cabinetKind),
    status: v.optional(cabinetStatus),
    sortBy: v.optional(
      v.union(v.literal("code"), v.literal("name"), v.literal("devices")),
    ),
    sortDirection: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
    includeDeviceCounts: v.optional(v.boolean()),
  },
  returns: paginationResultValidator(cabinetDirectoryRowValidator),
  handler: async (
    ctx,
    {
      paginationOpts,
      search,
      kind,
      status,
      sortBy = "code",
      sortDirection = "asc",
      includeDeviceCounts = true,
    },
  ) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const pageSize = Math.min(
      Math.max(1, paginationOpts.numItems),
      CABINET_DIRECTORY_PAGE_SIZE,
    );
    const needle = search?.trim();
    let result:
      | {
          page: Doc<"cabinets">[];
          isDone: boolean;
          continueCursor: string;
        }
      | undefined;
    let deviceSortRows: Doc<"cabinets">[] | undefined;
    let deviceCounts: Map<Id<"cabinets">, number> | undefined;
    if (needle && needle.length >= 2) {
      const codeNeedle = needle.toUpperCase();
      const numericFragmentMatches = /^\d+$/.test(needle)
        ? await ctx.db
            .query("cabinets")
            .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
            .take(MAX_LEGACY_CABINET_ROWS + 1)
        : [];
      if (numericFragmentMatches.length > MAX_LEGACY_CABINET_ROWS) {
        throw new Error(
          "Numeric cabinet search exceeds the safe 1,000-row limit; refine the search",
        );
      }
      const codePrefixQuery =
        /^[A-Z0-9-]+$/.test(codeNeedle) && codeNeedle.includes("-")
          ? (kind && status
              ? ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_kind_status_code", (q) =>
                    q
                      .eq("tenantId", tenantId)
                      .eq("kind", kind)
                      .eq("status", status)
                      .gte("code", codeNeedle)
                      .lt(
                        "code",
                        `${codeNeedle}${String.fromCharCode(0xffff)}`,
                      ),
                  )
              : kind
                ? ctx.db
                    .query("cabinets")
                    .withIndex("by_tenant_kind_code", (q) =>
                      q
                        .eq("tenantId", tenantId)
                        .eq("kind", kind)
                        .gte("code", codeNeedle)
                        .lt(
                          "code",
                          `${codeNeedle}${String.fromCharCode(0xffff)}`,
                        ),
                    )
                : status
                  ? ctx.db
                      .query("cabinets")
                      .withIndex("by_tenant_status_code", (q) =>
                        q
                          .eq("tenantId", tenantId)
                          .eq("status", status)
                          .gte("code", codeNeedle)
                          .lt(
                            "code",
                            `${codeNeedle}${String.fromCharCode(0xffff)}`,
                          ),
                      )
                  : ctx.db.query("cabinets").withIndex("by_tenant_code", (q) =>
                      q
                        .eq("tenantId", tenantId)
                        .gte("code", codeNeedle)
                        .lt(
                          "code",
                          `${codeNeedle}${String.fromCharCode(0xffff)}`,
                        ),
                    )
            ).take(MAX_LEGACY_CABINET_ROWS + 1)
          : Promise.resolve([]);
      const [codeMatches, nameMatches, prefixedCodeMatches] = await Promise.all(
        [
          ctx.db
            .query("cabinets")
            .withSearchIndex("search_code", (q) => {
              let query = q.search("code", needle).eq("tenantId", tenantId);
              if (kind) query = query.eq("kind", kind);
              if (status) query = query.eq("status", status);
              return query;
            })
            .take(MAX_LEGACY_CABINET_ROWS + 1),
          ctx.db
            .query("cabinets")
            .withSearchIndex("search_name", (q) => {
              let query = q.search("name", needle).eq("tenantId", tenantId);
              if (kind) query = query.eq("kind", kind);
              if (status) query = query.eq("status", status);
              return query;
            })
            .take(MAX_LEGACY_CABINET_ROWS + 1),
          codePrefixQuery,
        ],
      );
      const matches = new Map(
        [
          ...codeMatches,
          ...nameMatches,
          ...prefixedCodeMatches,
          ...numericFragmentMatches.filter((cabinet) =>
            `${cabinet.code} ${cabinet.name}`
              .toLocaleLowerCase()
              .includes(needle.toLocaleLowerCase()),
          ),
        ]
          .filter(
            (cabinet) =>
              cabinet.tenantId === tenantId &&
              (!kind || cabinet.kind === kind) &&
              (!status || cabinet.status === status),
          )
          .map((cabinet) => [cabinet._id, cabinet] as const),
      );
      if (matches.size > MAX_LEGACY_CABINET_ROWS) {
        throw new Error(
          "Cabinet search exceeds the safe 1,000-row limit; refine the search",
        );
      }
      const rows = [...matches.values()];
      if (sortBy === "devices") {
        deviceSortRows = rows;
      } else {
        rows.sort((left, right) => {
          const compared = left[sortBy].localeCompare(
            right[sortBy],
            undefined,
            {
              numeric: true,
              sensitivity: "base",
            },
          );
          const stableCompared =
            compared || String(left._id).localeCompare(String(right._id));
          return sortDirection === "asc" ? stableCompared : -stableCompared;
        });
        const rawOffset = paginationOpts.cursor?.startsWith("cabinet-search:")
          ? Number(paginationOpts.cursor.slice("cabinet-search:".length))
          : 0;
        const offset =
          Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
        const nextOffset = Math.min(offset + pageSize, rows.length);
        result = {
          page: rows.slice(offset, nextOffset),
          isDone: nextOffset >= rows.length,
          continueCursor:
            nextOffset >= rows.length ? "" : `cabinet-search:${nextOffset}`,
        };
      }
    } else if (sortBy === "devices") {
      const byScope =
        kind && status
          ? ctx.db
              .query("cabinets")
              .withIndex("by_tenant_kind_status_code", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("kind", kind)
                  .eq("status", status),
              )
          : kind
            ? ctx.db
                .query("cabinets")
                .withIndex("by_tenant_kind_code", (q) =>
                  q.eq("tenantId", tenantId).eq("kind", kind),
                )
            : status
              ? ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_status_code", (q) =>
                    q.eq("tenantId", tenantId).eq("status", status),
                  )
              : ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_code", (q) =>
                    q.eq("tenantId", tenantId),
                  );
      deviceSortRows = await byScope.take(MAX_LEGACY_CABINET_ROWS + 1);
      if (deviceSortRows.length > MAX_LEGACY_CABINET_ROWS) {
        throw new Error(
          "Device sorting exceeds the safe 1,000-cabinet limit; narrow the filters",
        );
      }
    } else if (sortBy === "name") {
      const byScope =
        kind && status
          ? ctx.db
              .query("cabinets")
              .withIndex("by_tenant_kind_status_name", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("kind", kind)
                  .eq("status", status),
              )
          : kind
            ? ctx.db
                .query("cabinets")
                .withIndex("by_tenant_kind_name", (q) =>
                  q.eq("tenantId", tenantId).eq("kind", kind),
                )
            : status
              ? ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_status_name", (q) =>
                    q.eq("tenantId", tenantId).eq("status", status),
                  )
              : ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_name", (q) =>
                    q.eq("tenantId", tenantId),
                  );
      result = await byScope
        .order(sortDirection)
        .paginate({ ...paginationOpts, numItems: pageSize });
    } else {
      const byScope =
        kind && status
          ? ctx.db
              .query("cabinets")
              .withIndex("by_tenant_kind_status_code", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("kind", kind)
                  .eq("status", status),
              )
          : kind
            ? ctx.db
                .query("cabinets")
                .withIndex("by_tenant_kind_code", (q) =>
                  q.eq("tenantId", tenantId).eq("kind", kind),
                )
            : status
              ? ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_status_code", (q) =>
                    q.eq("tenantId", tenantId).eq("status", status),
                  )
              : ctx.db
                  .query("cabinets")
                  .withIndex("by_tenant_code", (q) =>
                    q.eq("tenantId", tenantId),
                  );
      result = await byScope
        .order(sortDirection)
        .paginate({ ...paginationOpts, numItems: pageSize });
    }
    if (deviceSortRows) {
      const [internetCables, tvCables, switches] = await Promise.all([
        ctx.db
          .query("internetCables")
          .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId))
          .take(CABINET_DEVICE_SORT_LIMIT + 1),
        ctx.db
          .query("tvCables")
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .take(CABINET_DEVICE_SORT_LIMIT + 1),
        ctx.db
          .query("switches")
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .take(CABINET_DEVICE_SORT_LIMIT + 1),
      ]);
      if (
        internetCables.length > CABINET_DEVICE_SORT_LIMIT ||
        tvCables.length > CABINET_DEVICE_SORT_LIMIT ||
        switches.length > CABINET_DEVICE_SORT_LIMIT
      ) {
        throw new Error(
          "This tenant has too many assets for safe device sorting; use code or name sorting",
        );
      }
      const counts = new Map<Id<"cabinets">, number>();
      for (const cabinet of deviceSortRows) counts.set(cabinet._id, 0);
      for (const asset of [...internetCables, ...tvCables, ...switches]) {
        const cabinetId = asset.cabinetId;
        if (counts.has(cabinetId)) {
          counts.set(cabinetId, (counts.get(cabinetId) ?? 0) + 1);
        }
      }
      deviceCounts = counts;
      deviceSortRows.sort((left, right) => {
        const compared =
          (counts.get(left._id) ?? 0) - (counts.get(right._id) ?? 0);
        const stableCompared =
          compared ||
          left.code.localeCompare(right.code, undefined, { numeric: true }) ||
          String(left._id).localeCompare(String(right._id));
        return sortDirection === "asc" ? stableCompared : -stableCompared;
      });
      const cursorPrefix = "cabinet-device-sort:";
      const rawOffset = paginationOpts.cursor?.startsWith(cursorPrefix)
        ? Number(paginationOpts.cursor.slice(cursorPrefix.length))
        : 0;
      const offset =
        Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
      const nextOffset = Math.min(offset + pageSize, deviceSortRows.length);
      result = {
        page: deviceSortRows.slice(offset, nextOffset),
        isDone: nextOffset >= deviceSortRows.length,
        continueCursor:
          nextOffset >= deviceSortRows.length
            ? ""
            : `${cursorPrefix}${nextOffset}`,
      };
    }
    if (!result) throw new Error("Cabinet directory did not produce a page");
    const page = deviceCounts
      ? result.page.map((cabinet) => ({
          ...cabinet,
          deviceCount: deviceCounts.get(cabinet._id) ?? 0,
          deviceCountExact: true,
          deviceCountAvailable: true,
        }))
      : includeDeviceCounts
        ? await Promise.all(
            result.page.map(async (cabinet) => {
              const assets =
                cabinet.kind === "internet"
                  ? await ctx.db
                      .query("internetCables")
                      .withIndex("by_cabinet", (q) =>
                        q.eq("cabinetId", cabinet._id),
                      )
                      .take(CABINET_DEVICE_COUNT_LIMIT + 1)
                  : cabinet.kind === "tv"
                    ? await ctx.db
                        .query("tvCables")
                        .withIndex("by_cabinet", (q) =>
                          q.eq("cabinetId", cabinet._id),
                        )
                        .take(CABINET_DEVICE_COUNT_LIMIT + 1)
                    : await ctx.db
                        .query("switches")
                        .withIndex("by_cabinet", (q) =>
                          q.eq("cabinetId", cabinet._id),
                        )
                        .take(CABINET_DEVICE_COUNT_LIMIT + 1);
              const available = assets.every(
                (asset) => asset.tenantId === tenantId,
              );
              const exact = assets.length <= CABINET_DEVICE_COUNT_LIMIT;
              return {
                ...cabinet,
                deviceCount: available
                  ? Math.min(assets.length, CABINET_DEVICE_COUNT_LIMIT)
                  : null,
                deviceCountExact: available && exact,
                deviceCountAvailable: available,
              };
            }),
          )
        : result.page.map((cabinet) => ({
            ...cabinet,
            deviceCount: null,
            deviceCountExact: false,
            deviceCountAvailable: false,
          }));
    return { ...result, page };
  },
});

/** Bounded cabinet rows for map/tree rendering; use cursors to load topology. */
export const topologyPage = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(cabinetTopologyRowValidator),
  handler: async (ctx, { paginationOpts }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const result = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId))
      .order("asc")
      .paginate({
        ...paginationOpts,
        numItems: Math.min(Math.max(1, paginationOpts.numItems), 50),
      });
    return {
      ...result,
      page: result.page.map((cabinet) => ({
        _id: cabinet._id,
        _creationTime: cabinet._creationTime,
        kind: cabinet.kind,
        name: cabinet.name,
        code: cabinet.code,
        location: cabinet.location,
        ...(cabinet.zone !== undefined ? { zone: cabinet.zone } : {}),
        ...(cabinet.parentCabinetId !== undefined
          ? { parentCabinetId: cabinet.parentCabinetId }
          : {}),
        ...(cabinet.gpsLat !== undefined ? { gpsLat: cabinet.gpsLat } : {}),
        ...(cabinet.gpsLng !== undefined ? { gpsLng: cabinet.gpsLng } : {}),
        status: cabinet.status,
      })),
    };
  },
});

/**
 * Bounded, tenant-scoped graph summaries. The graph needs only aggregate
 * amperage/service counts, so asset and customer documents stay on the
 * server. Per-cabinet reads fail closed above the bound instead of reporting
 * a misleading partial total.
 */
export const topologyStatsPage = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(
    v.object({
      cabinetId: v.id("cabinets"),
      amperage: v.union(v.number(), v.null()),
      switchCount: v.union(v.number(), v.null()),
      customerCount: v.union(v.number(), v.null()),
      internetCount: v.union(v.number(), v.null()),
    }),
  ),
  handler: async (ctx, { paginationOpts }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const cabinets = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId))
      .order("asc")
      .paginate({
        ...paginationOpts,
        numItems: Math.min(
          Math.max(1, paginationOpts.numItems),
          TOPOLOGY_STATS_PAGE_SIZE,
        ),
      });

    const page = await Promise.all(
      cabinets.page.map(async (cabinet) => {
        const [internet, switches, cables] = await Promise.all([
          ctx.db
            .query("internetCables")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id))
            .take(TOPOLOGY_ASSET_LIMIT + 1),
          ctx.db
            .query("switches")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id))
            .take(TOPOLOGY_ASSET_LIMIT + 1),
          ctx.db
            .query("tvCables")
            .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinet._id))
            .take(TOPOLOGY_ASSET_LIMIT + 1),
        ]);

        if (
          internet.length > TOPOLOGY_ASSET_LIMIT ||
          internet.some((asset) => asset.tenantId !== tenantId) ||
          switches.length > TOPOLOGY_ASSET_LIMIT ||
          cables.length > TOPOLOGY_ASSET_LIMIT ||
          switches.some((asset) => asset.tenantId !== tenantId) ||
          cables.some((asset) => asset.tenantId !== tenantId)
        ) {
          return {
            cabinetId: cabinet._id,
            amperage: null,
            switchCount: null,
            customerCount: null,
            internetCount: null,
          };
        }

        const clientIds = [
          ...new Set([
            ...internet.map((asset) => asset.clientId),
            ...switches.map((asset) => asset.clientId),
            ...cables.map((asset) => asset.clientId),
          ]),
        ];
        const clients = await Promise.all(
          clientIds.map((id) => ctx.db.get(id)),
        );
        const clientsAreTenantScoped = clients.every(
          (client) => client?.tenantId === tenantId,
        );
        const switchCapacities = switches.map(
          (asset) => parseSwitchTypeLabel(asset.type)?.capacity,
        );
        const hasUnknownCapacity = switchCapacities.some(
          (capacity) => capacity === undefined,
        );

        return {
          cabinetId: cabinet._id,
          amperage: hasUnknownCapacity
            ? null
            : switchCapacities.reduce<number>(
                (sum, capacity) => sum + (capacity ?? 0),
                0,
              ),
          switchCount: switches.length,
          internetCount: internet.length,
          customerCount: clientsAreTenantScoped ? clientIds.length : null,
        };
      }),
    );
    return { ...cabinets, page };
  },
});

/**
 * Compatibility tenant-wide device counts. The paginated Cabinets directory
 * uses bounded per-cabinet reads; this endpoint refuses large tenants.
 */
export const deviceCounts = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    const counts: Record<string, number> = {};
    if (user.role === ROLES.CUSTOMER) return counts; // internal network data
    canViewNetwork(user);
    if (!tenantId) return counts;
    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_DEVICE_ROWS + 1);
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_DEVICE_ROWS + 1);
    const internet = await ctx.db
      .query("internetCables")
      .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_DEVICE_ROWS + 1);
    if (
      internet.length > MAX_LEGACY_DEVICE_ROWS ||
      cables.length > MAX_LEGACY_DEVICE_ROWS ||
      switches.length > MAX_LEGACY_DEVICE_ROWS
    ) {
      throw new Error(
        "Legacy device counts exceed the 2,000-row safety limit; use the paginated Cabinets directory",
      );
    }
    for (const cable of internet)
      counts[cable.cabinetId] = (counts[cable.cabinetId] ?? 0) + 1;
    for (const c of cables) {
      counts[c.cabinetId] = (counts[c.cabinetId] ?? 0) + 1;
    }
    for (const s of switches) {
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

/** Small cabinet header/photo payload shared by detail and network previews. */
export const detailHeader = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) return null;
    canViewNetwork(user);
    const cabinetId = ctx.db.normalizeId("cabinets", args.id);
    if (!cabinetId) return null;
    const cabinet = await ctx.db.get(cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId) return null;
    return {
      cabinet: {
        ...cabinet,
        photoUrl: cabinet.photoStorageId
          ? await getVerifiedStorageUrl(ctx, {
              storageId: cabinet.photoStorageId,
              tenantId,
              kind: "cabinetPhoto",
            })
          : null,
      },
    };
  },
});

const MAX_CABINET_PAGE_SIZE = 50;
const boundedCabinetPagination = (numItems: number) =>
  Math.max(1, Math.min(numItems, MAX_CABINET_PAGE_SIZE));

/** TV cables attached to one authorized cabinet, with page-scoped client labels. */
export const cablesPage = query({
  args: {
    cabinetId: v.id("cabinets"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const visible = await getVisibleCabinet(ctx, args.cabinetId);
    if (!visible || visible.cabinet.kind !== "tv") {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("tvCables")
      .withIndex("by_cabinet_code", (q) =>
        q.eq("cabinetId", visible.cabinet._id),
      )
      .order("asc")
      .paginate({
        ...args.paginationOpts,
        numItems: boundedCabinetPagination(args.paginationOpts.numItems),
      });
    if (result.page.some((cable) => cable.tenantId !== visible.tenantId)) {
      throw new Error(
        "Cabinet contains inconsistent tenant references; cable page was withheld for review.",
      );
    }
    const page = await Promise.all(
      result.page.map(async (cable) => {
        const client = await ctx.db.get(cable.clientId);
        const sameTenant = client?.tenantId === visible.tenantId;
        if (!sameTenant)
          throw new Error(
            "Cable references a client outside this tenant; page withheld for review.",
          );
        return {
          _id: cable._id,
          code: cable.code,
          price: cable.price,
          status: cable.status,
          waived: cable.waived,
          clientId: cable.clientId,
          clientName: sameTenant
            ? `${client.name} ${client.family ?? ""}`
                .replace(/\s+/g, " ")
                .trim()
            : "—",
          clientCode: sameTenant ? client.code : "",
          clientStatus: sameTenant ? client.status : null,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Electricity switches attached to one cabinet, with only each page's latest meter reading. */
export const switchesPage = query({
  args: {
    cabinetId: v.id("cabinets"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const visible = await getVisibleCabinet(ctx, args.cabinetId);
    if (!visible || visible.cabinet.kind !== "electricity") {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("switches")
      .withIndex("by_cabinet_code", (q) =>
        q.eq("cabinetId", visible.cabinet._id),
      )
      .order("asc")
      .paginate({
        ...args.paginationOpts,
        numItems: boundedCabinetPagination(args.paginationOpts.numItems),
      });
    if (
      result.page.some(
        (networkSwitch) => networkSwitch.tenantId !== visible.tenantId,
      )
    ) {
      throw new Error(
        "Cabinet contains inconsistent tenant references; switch page was withheld for review.",
      );
    }
    const page = await Promise.all(
      result.page.map(async (networkSwitch) => {
        const [client, latest] = await Promise.all([
          ctx.db.get(networkSwitch.clientId),
          ctx.db
            .query("readings")
            .withIndex("by_switch_period", (q) =>
              q.eq("switchId", networkSwitch._id),
            )
            .order("desc")
            .first(),
        ]);
        const sameTenant = client?.tenantId === visible.tenantId;
        if (!sameTenant)
          throw new Error(
            "Switch references a client outside this tenant; page withheld for review.",
          );
        return {
          _id: networkSwitch._id,
          code: networkSwitch.code,
          type: networkSwitch.type,
          billingMode: networkSwitch.billingMode,
          cableCode: networkSwitch.cableCode,
          status: networkSwitch.status,
          waived: networkSwitch.waived,
          clientId: networkSwitch.clientId,
          clientName: sameTenant
            ? `${client.name} ${client.family ?? ""}`
                .replace(/\s+/g, " ")
                .trim()
            : "—",
          clientCode: sameTenant ? client.code : "",
          clientStatus: sameTenant ? client.status : null,
          latestReading: latest
            ? {
                year: latest.year,
                month: latest.month,
                currValue: latest.currValue,
                kwh: latest.kwh,
                via: latest.via ?? "manual",
              }
            : null,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Recent cabinet upload summaries; only URLs for the visible page are resolved. */
export const uploadsPage = query({
  args: {
    cabinetId: v.id("cabinets"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const visible = await getVisibleCabinet(ctx, args.cabinetId);
    if (!visible || visible.cabinet.kind !== "electricity") {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("uploads")
      .withIndex("by_cabinet_created_at", (q) =>
        q.eq("cabinetId", visible.cabinet._id),
      )
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 20),
      });
    if (result.page.some((upload) => upload.tenantId !== visible.tenantId)) {
      throw new Error(
        "Cabinet contains inconsistent tenant references; upload page was withheld for review.",
      );
    }
    const page = await Promise.all(
      result.page.map(async (upload) => ({
        _id: upload._id,
        year: upload.year,
        month: upload.month,
        status: upload.status,
        readingsCreated: upload.readingsCreated,
        error: upload.error,
        createdAt: upload.createdAt,
        imageUrl: await getVerifiedStorageUrl(ctx, {
          storageId: upload.storageId,
          tenantId: visible.tenantId,
          kind: "meterPhoto",
        }),
      })),
    );
    return { ...result, page };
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
      ctx.db
        .query("tvCables")
        .withIndex("by_cabinet_code", (q) => q.eq("cabinetId", cabinet._id))
        .take(501),
      ctx.db
        .query("switches")
        .withIndex("by_cabinet_code", (q) => q.eq("cabinetId", cabinet._id))
        .take(501),
      ctx.db
        .query("uploads")
        .withIndex("by_cabinet_created_at", (q) =>
          q.eq("cabinetId", cabinet._id),
        )
        .order("desc")
        .take(20),
    ]);
    if (cables.length > 500 || switches.length > 500) {
      throw new Error(
        "Cabinet has too many attached assets for the legacy detail query; use paginated asset queries.",
      );
    }
    if (
      cables.some((cable) => cable.tenantId !== tenantId) ||
      switches.some((networkSwitch) => networkSwitch.tenantId !== tenantId) ||
      uploads.some((upload) => upload.tenantId !== tenantId)
    ) {
      throw new Error(
        "Cabinet contains inconsistent tenant references; detail was withheld for review.",
      );
    }

    const clientIds = new Set([
      ...cables.map((c) => c.clientId),
      ...switches.map((s) => s.clientId),
    ]);
    const clients = await Promise.all(
      [...clientIds].map((clientId) => ctx.db.get(clientId)),
    );
    if (clients.some((client) => !client || client.tenantId !== tenantId)) {
      throw new Error(
        "Cabinet assets reference clients outside this tenant; detail was withheld for review.",
      );
    }
    const clientsById = new Map(
      clients.flatMap((client) =>
        client && client.tenantId === tenantId
          ? [[client._id, client] as const]
          : [],
      ),
    );
    const clientName = (id: (typeof cables)[number]["clientId"]) => {
      const c = clientsById.get(id);
      return c
        ? `${c.name} ${c.family ?? ""}`.replace(/\s+/g, " ").trim()
        : "—";
    };
    const clientCode = (id: (typeof cables)[number]["clientId"]) =>
      clientsById.get(id)?.code ?? "";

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
              ? {
                  year: last.year,
                  month: last.month,
                  currValue: last.currValue,
                  kwh: last.kwh,
                  via: last.via ?? "manual",
                }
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
      uploads.map(async (u) => ({
        _id: u._id,
        year: u.year,
        month: u.month,
        status: u.status,
        readingsCreated: u.readingsCreated,
        error: u.error,
        createdAt: u.createdAt,
        imageUrl: await getVerifiedStorageUrl(ctx, {
          storageId: u.storageId,
          tenantId,
          kind: "meterPhoto",
        }),
      })),
    );

    return {
      cabinet: {
        ...cabinet,
        photoUrl: cabinet.photoStorageId
          ? await getVerifiedStorageUrl(ctx, {
              storageId: cabinet.photoStorageId,
              tenantId,
              kind: "cabinetPhoto",
            })
          : null,
      },
      cables: cableRows,
      switches: switchRows,
      uploads: uploadRows,
      counts: {
        cables: cableRows.length,
        switches: switchRows.length,
        clients: new Set([
          ...cables.map((c) => c.clientId),
          ...switches.map((s) => s.clientId),
        ]).size,
      },
    };
  },
});

export const create = aggregateMutation({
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
      .withIndex("by_tenant_code", (q) =>
        q.eq("tenantId", tenantId).eq("code", code),
      )
      .unique();
    if (dup) throw new Error(`Cabinet code ${code} already exists`);

    // Upstream cabinet is optional (grid-fed roots have none); when given it
    // must exist inside the same tenant and cabinet network.
    if (args.parentCabinetId) {
      const parent = await ctx.db.get(args.parentCabinetId);
      if (!parent || parent.tenantId !== tenantId) {
        throw new Error("Upstream cabinet not found in your tenant");
      }
      if (parent.kind !== args.kind) {
        throw new Error("Connected cabinets must be the same type");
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

/** Set a cabinet's coordinates from an authorized tenant field visit. */
export const setGpsLocation = aggregateMutation({
  args: {
    id: v.id("cabinets"),
    gpsLat: v.number(),
    gpsLng: v.number(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.FIELD_OPERATOR
    ) {
      throw new Error(
        "Forbidden: only tenant admins and field operators can set cabinet GPS locations",
      );
    }
    if (!tenantId) throw new Error("No tenant assigned to this account");
    if (
      !Number.isFinite(args.gpsLat) ||
      args.gpsLat < -90 ||
      args.gpsLat > 90 ||
      !Number.isFinite(args.gpsLng) ||
      args.gpsLng < -180 ||
      args.gpsLng > 180
    ) {
      throw new Error("Enter a valid latitude and longitude");
    }

    const cabinet = await ctx.db.get(args.id);
    if (!cabinet || cabinet.tenantId !== tenantId) {
      throw new Error("Cabinet not found in your tenant");
    }
    if (cabinet.gpsLat === args.gpsLat && cabinet.gpsLng === args.gpsLng) {
      return false;
    }

    await ctx.db.patch(args.id, { gpsLat: args.gpsLat, gpsLng: args.gpsLng });
    await audit(ctx, {
      tenantId,
      type: "cabinet.gps_updated",
      entity: "cabinets",
      entityId: args.id,
      actorId: user._id,
      summary: `GPS location updated for cabinet ${cabinet.code}`,
    });
    return true;
  },
});

export const update = aggregateMutation({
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
        let cursor: typeof cabinet | null = await ctx.db.get(
          args.parentCabinetId,
        );
        if (!cursor || cursor.tenantId !== cabinet.tenantId) {
          throw new Error("Parent cabinet not found in your tenant");
        }
        if (cursor.kind !== cabinet.kind) {
          throw new Error("Connected cabinets must be the same type");
        }
        let depth = 0;
        while (cursor?.parentCabinetId && depth < 50) {
          if (cursor.parentCabinetId === args.id) {
            throw new Error(
              "Connecting these cabinets would create a circular dependency",
            );
          }
          cursor = await ctx.db.get(cursor.parentCabinetId);
          depth++;
        }
        // Do not accept a parent chain whose full ancestry could not be
        // checked. The old bounded loop stopped silently, allowing a cycle
        // farther than 50 links away to be written.
        if (cursor?.parentCabinetId) {
          throw new Error("Parent hierarchy is too deep to validate safely");
        }
      }
      patch.parentCabinetId = args.parentCabinetId ?? undefined;
    }
    await ctx.db.patch(args.id, patch);

    const changes: string[] = [];
    if (args.name !== undefined && args.name.trim() !== cabinet.name)
      changes.push(`renamed "${cabinet.name}" → "${args.name.trim()}"`);
    if (
      args.location !== undefined &&
      args.location.trim() !== cabinet.location
    )
      changes.push(`location → "${args.location.trim()}"`);
    if (
      args.zone !== undefined &&
      (args.zone.trim() || undefined) !== cabinet.zone
    )
      changes.push(`zone → "${args.zone.trim() || "—"}"`);
    if (
      args.parentCabinetId !== undefined &&
      args.parentCabinetId !== cabinet.parentCabinetId
    )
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
export const createInternal = aggregateInternalMutation({
  args: {
    tenantId: v.id("tenants"),
    kind: cabinetKind,
    name: v.string(),
    code: v.string(),
    location: v.string(),
    zone: v.optional(v.string()),
    /** Upstream cabinet this one is fed from (same tenant; created first). */
    parentCabinetId: v.optional(v.id("cabinets")),
    gpsLat: v.optional(v.number()),
    gpsLng: v.optional(v.number()),
    status: v.optional(cabinetStatus),
  },
  handler: async (ctx, args) => {
    const code = args.code.trim().toUpperCase();
    const duplicate = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant_code", (q) =>
        q.eq("tenantId", args.tenantId).eq("code", code),
      )
      .first();
    if (duplicate) throw new Error(`Cabinet code ${code} already exists`);
    if (args.parentCabinetId) {
      const parent = await ctx.db.get(args.parentCabinetId);
      if (!parent || parent.tenantId !== args.tenantId) {
        throw new Error(
          `Upstream cabinet ${args.parentCabinetId} not found in this tenant`,
        );
      }
    }
    return await ctx.db.insert("cabinets", {
      tenantId: args.tenantId,
      kind: args.kind,
      name: args.name,
      code,
      location: args.location,
      zone: args.zone,
      parentCabinetId: args.parentCabinetId,
      gpsLat: args.gpsLat,
      gpsLng: args.gpsLng,
      status: args.status ?? "operational",
    });
  },
});

export const remove = aggregateMutation({
  args: { id: v.id("cabinets") },
  handler: async (ctx, args) => {
    const user = await requireTenantId(ctx).then((r) => r.user);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden: only admins can delete cabinets");
    }
    const cabinet = await ctx.db.get(args.id);
    if (!cabinet) return;
    await requireStaff(ctx, cabinet.tenantId);

    const [cables, switches, child, note] = await Promise.all([
      ctx.db
        .query("tvCables")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.id))
        .first(),
      ctx.db
        .query("switches")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.id))
        .first(),
      ctx.db
        .query("cabinets")
        .withIndex("by_parent", (q) => q.eq("parentCabinetId", args.id))
        .first(),
      ctx.db
        .query("internalNotes")
        .withIndex("by_tenant_cabinet_created", (q) =>
          q.eq("tenantId", cabinet.tenantId).eq("cabinetId", cabinet._id),
        )
        .first(),
    ]);
    if (note) {
      throw new Error(
        "Cabinet has internal notes that must be retained; deletion is blocked",
      );
    }
    if (cables || switches || child) {
      throw new Error(
        "Cabinet still has attached assets or child cabinets; reassign them first",
      );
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
    const internetCable = await ctx.db
      .query("internetCables")
      .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.id))
      .first();
    if (internetCable) throw new Error("Cabinet still has Internet cables");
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
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN
    ) {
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
    const MAX_HISTORY_ASSETS_PER_KIND = 200;
    const MAX_HISTORY_EVENTS = 5_000;
    const [cables, switches] = await Promise.all([
      ctx.db
        .query("tvCables")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
        .take(MAX_HISTORY_ASSETS_PER_KIND + 1),
      ctx.db
        .query("switches")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", cabinetId))
        .take(MAX_HISTORY_ASSETS_PER_KIND + 1),
    ]);
    if (
      cables.length > MAX_HISTORY_ASSETS_PER_KIND ||
      switches.length > MAX_HISTORY_ASSETS_PER_KIND
    ) {
      throw new Error(
        "Cabinet history has too many attached assets to clear in one operation",
      );
    }
    if (
      [...cables, ...switches].some(
        (asset) => asset.tenantId !== cabinet.tenantId,
      )
    ) {
      throw new Error("Cabinet history contains a cross-tenant asset link");
    }
    const entitySets: { entity: string; ids: string[] }[] = [
      { entity: "cabinets", ids: [cabinetId] },
      { entity: "tvCables", ids: cables.map((c) => c._id) },
      { entity: "switches", ids: switches.map((s) => s._id) },
    ];
    const eventIds: Id<"events">[] = [];
    let scannedEvents = 0;
    for (const { entity, ids } of entitySets) {
      for (const id of ids) {
        const remaining = MAX_HISTORY_EVENTS - scannedEvents;
        const events = await ctx.db
          .query("events")
          .withIndex("by_tenant_entity_entityId", (q) =>
            q
              .eq("tenantId", cabinet.tenantId)
              .eq("entity", entity)
              .eq("entityId", id),
          )
          .take(remaining + 1);
        if (events.length > remaining) {
          throw new Error(
            "Cabinet history exceeds the safe one-operation clear limit",
          );
        }
        scannedEvents += events.length;
        eventIds.push(...events.map((event) => event._id));
      }
    }
    for (const eventId of eventIds) await ctx.db.delete(eventId);
    const removed = eventIds.length;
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
