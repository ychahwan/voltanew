import { validateActivationDate } from "../lib/service-proration";
import { internetPlanForMonth } from "../lib/internet-plan";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, type QueryCtx } from "./_generated/server";
import { mutation, internalMutation } from "./overviewAggregates";
import {
  countTenantSwitchStatuses,
  countTenantTvCableStatuses,
} from "./overviewAggregates";
import { networkDirectoryCountsReady } from "./rollupStatus";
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
import {
  assertStatusTransition,
  assertValidPricing,
} from "../lib/network-validation";

const MAX_SWITCH_HISTORY_EVENTS_TO_CLEAR = 5_000;
const MAX_LEGACY_NETWORK_ASSETS = 1_000;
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
function isValidSwitchType(
  type: string,
  catalog: readonly SwitchTypeDef[],
): boolean {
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
      if (!client || client.userId !== user._id || client.tenantId !== tenantId)
        return [];
      const cables = await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (cables.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy client cable list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return cables.filter((cable) => cable.tenantId === tenantId);
    }

    canViewNetwork(user);

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: same tenant guard as listSwitches (cable codes/prices are
      // tenant-private).
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      const cables = await ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (cables.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy client cable list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return cables.filter((cable) => cable.tenantId === tenantId);
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
      const cables = await ctx.db
        .query("tvCables")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (cables.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy cabinet cable list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return cables.filter((cable) => cable.tenantId === tenantId);
    }
    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_NETWORK_ASSETS + 1);
    if (cables.length > MAX_LEGACY_NETWORK_ASSETS) {
      throw new Error(
        "This legacy tenant cable list exceeds its safe 1,000-row limit; use tvCablePage",
      );
    }
    return cables;
  },
});

/** Bounded TV-cable rows with tenant-verified display labels for Network. */
export const tvCablePage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sortBy: v.optional(v.union(v.literal("code"), v.literal("status"))),
    sortDirection: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const search = args.search?.trim().toUpperCase();
    if (search && !/^[A-Z0-9-]+$/.test(search)) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const pageOptions = {
      ...args.paginationOpts,
      numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 100)),
    };
    const status = args.status;
    const sortBy = args.sortBy ?? "code";
    const useStatusSort = sortBy === "status" && !search;
    const codeToken =
      search && !search.includes("-") && /^[A-Z0-9]{2,}$/.test(search)
        ? search
        : undefined;
    const result = codeToken
      ? await ctx.db
          .query("tvCables")
          .withSearchIndex("search_code", (q) => {
            const searchQuery = q
              .search("code", codeToken)
              .eq("tenantId", tenantId);
            return status ? searchQuery.eq("status", status) : searchQuery;
          })
          .paginate(pageOptions)
      : await (
          useStatusSort
            ? ctx.db
                .query("tvCables")
                .withIndex("by_tenant_status_code", (q) =>
                  status
                    ? q.eq("tenantId", tenantId).eq("status", status)
                    : q.eq("tenantId", tenantId),
                )
            : status
            ? ctx.db
                .query("tvCables")
                .withIndex("by_tenant_status_code", (q) => {
                  const range = q.eq("tenantId", tenantId).eq("status", status);
                  return search
                    ? range
                        .gte("code", search)
                        .lt("code", `${search}${String.fromCharCode(0xffff)}`)
                    : range;
                })
            : ctx.db
                .query("tvCables")
                .withIndex("by_tenant_code", (q) => {
                  const range = q.eq("tenantId", tenantId);
                  return search
                    ? range
                        .gte("code", search)
                        .lt("code", `${search}${String.fromCharCode(0xffff)}`)
                    : range;
                })
        ).order(args.sortDirection ?? "asc").paginate(pageOptions);
    const page = await Promise.all(
      result.page.map(async (cable) => {
        const [client, cabinet] = await Promise.all([
          ctx.db.get(cable.clientId),
          ctx.db.get(cable.cabinetId),
        ]);
        return {
          ...cable,
          clientName:
            client?.tenantId === tenantId
              ? `${client.name} ${client.family ?? ""}`.trim()
              : cable.clientId,
          clientStatus: client?.tenantId === tenantId ? client.status : null,
          cabinetCode:
            cabinet?.tenantId === tenantId ? cabinet.code : cable.cabinetId,
          cabinetZone:
            cabinet?.tenantId === tenantId ? cabinet.zone : undefined,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Bounded switch rows with tenant-verified display labels for Network. */
export const switchPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sortBy: v.optional(v.union(v.literal("code"), v.literal("status"))),
    sortDirection: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
    type: v.optional(v.string()),
    billingMode: v.optional(switchBillingModeValidator),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const search = args.search?.trim().toUpperCase();
    if (search && !/^[A-Z0-9-]+$/.test(search)) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const pageOptions = {
      ...args.paginationOpts,
      numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 100)),
    };
    const switches = ctx.db.query("switches");
    const { type, billingMode, status } = args;
    const sortBy = args.sortBy ?? "code";
    const useStatusSort = sortBy === "status" && !search;
    let indexedQuery = switches.withIndex("by_tenant_code", (q) => {
      const range = q.eq("tenantId", tenantId);
      return search
        ? range
            .gte("code", search)
            .lt("code", `${search}${String.fromCharCode(0xffff)}`)
        : range;
    });
    if (type && billingMode && status) {
      indexedQuery = switches.withIndex(
        "by_tenant_billing_type_status_code",
        (q) => {
          const range = q
            .eq("tenantId", tenantId)
            .eq("billingMode", billingMode)
            .eq("type", type)
            .eq("status", status);
          return search
            ? range
                .gte("code", search)
                .lt("code", `${search}${String.fromCharCode(0xffff)}`)
            : range;
        },
      );
    } else if (type && billingMode) {
      indexedQuery = switches.withIndex("by_tenant_billing_type_code", (q) => {
        const range = q
          .eq("tenantId", tenantId)
          .eq("billingMode", billingMode)
          .eq("type", type);
        return search
          ? range
              .gte("code", search)
              .lt("code", `${search}${String.fromCharCode(0xffff)}`)
          : range;
      });
    } else if (type && status) {
      indexedQuery = switches.withIndex("by_tenant_type_status_code", (q) => {
        const range = q
          .eq("tenantId", tenantId)
          .eq("type", type)
          .eq("status", status);
        return search
          ? range
              .gte("code", search)
              .lt("code", `${search}${String.fromCharCode(0xffff)}`)
          : range;
      });
    } else if (type) {
      indexedQuery = switches.withIndex("by_tenant_type_code", (q) => {
        const range = q.eq("tenantId", tenantId).eq("type", type);
        return search
          ? range
              .gte("code", search)
              .lt("code", `${search}${String.fromCharCode(0xffff)}`)
          : range;
      });
    } else if (billingMode && status) {
      indexedQuery = switches.withIndex(
        "by_tenant_billing_status_code",
        (q) => {
          const range = q
            .eq("tenantId", tenantId)
            .eq("billingMode", billingMode)
            .eq("status", status);
          return search
            ? range
                .gte("code", search)
                .lt("code", `${search}${String.fromCharCode(0xffff)}`)
            : range;
        },
      );
    } else if (billingMode) {
      indexedQuery = switches.withIndex("by_tenant_billing_mode_code", (q) => {
        const range = q.eq("tenantId", tenantId).eq("billingMode", billingMode);
        return search
          ? range
              .gte("code", search)
              .lt("code", `${search}${String.fromCharCode(0xffff)}`)
          : range;
      });
    } else if (status) {
      indexedQuery = switches.withIndex("by_tenant_status_code", (q) => {
        const range = q.eq("tenantId", tenantId).eq("status", status);
        return search
          ? range
              .gte("code", search)
              .lt("code", `${search}${String.fromCharCode(0xffff)}`)
          : range;
      });
    }
    const codeToken =
      search && !search.includes("-") && /^[A-Z0-9]{2,}$/.test(search)
        ? search
        : undefined;
    const statusSortedQuery = type && billingMode
      ? switches.withIndex("by_tenant_billing_type_status_code", (q) => {
          const scoped = q.eq("tenantId", tenantId).eq("billingMode", billingMode).eq("type", type);
          return status ? scoped.eq("status", status) : scoped;
        })
      : type
        ? switches.withIndex("by_tenant_type_status_code", (q) => {
            const scoped = q.eq("tenantId", tenantId).eq("type", type);
            return status ? scoped.eq("status", status) : scoped;
          })
        : billingMode
          ? switches.withIndex("by_tenant_billing_status_code", (q) => {
              const scoped = q.eq("tenantId", tenantId).eq("billingMode", billingMode);
              return status ? scoped.eq("status", status) : scoped;
            })
          : switches.withIndex("by_tenant_status_code", (q) =>
              status
                ? q.eq("tenantId", tenantId).eq("status", status)
                : q.eq("tenantId", tenantId),
            );
    const result = codeToken
      ? await ctx.db
          .query("switches")
          .withSearchIndex("search_code", (q) => {
            let searchQuery = q
              .search("code", codeToken)
              .eq("tenantId", tenantId);
            if (type) searchQuery = searchQuery.eq("type", type);
            if (billingMode)
              searchQuery = searchQuery.eq("billingMode", billingMode);
            if (status) searchQuery = searchQuery.eq("status", status);
            return searchQuery;
          })
          .paginate(pageOptions)
      : await (useStatusSort ? statusSortedQuery : indexedQuery)
          .order(args.sortDirection ?? "asc")
          .paginate(pageOptions);
    const page = await Promise.all(
      result.page.map(async (networkSwitch) => {
        const [client, cabinet] = await Promise.all([
          ctx.db.get(networkSwitch.clientId),
          ctx.db.get(networkSwitch.cabinetId),
        ]);
        return {
          ...networkSwitch,
          clientName:
            client?.tenantId === tenantId
              ? `${client.name} ${client.family ?? ""}`.trim()
              : networkSwitch.clientId,
          clientStatus: client?.tenantId === tenantId ? client.status : null,
          cabinetCode:
            cabinet?.tenantId === tenantId
              ? cabinet.code
              : networkSwitch.cabinetId,
          cabinetZone:
            cabinet?.tenantId === tenantId ? cabinet.zone : undefined,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Exact tenant-scoped directory totals, backed by resumable status rollups. */
export const directoryCounts = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;
    canViewNetwork(user);

    if (await networkDirectoryCountsReady(ctx)) {
      const [cables, switches] = await Promise.all([
        countTenantTvCableStatuses(ctx, tenantId),
        countTenantSwitchStatuses(ctx, tenantId),
      ]);
      return {
        tvCables: cables.reduce((total, count) => total + count, 0),
        switches: switches.reduce((total, count) => total + count, 0),
      };
    }

    const [cables, switches] = await Promise.all([
      ctx.db
        .query("tvCables")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(5_001),
      ctx.db
        .query("switches")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(5_001),
    ]);
    return {
      tvCables: cables.length <= 5_000 ? cables.length : null,
      switches: switches.length <= 5_000 ? switches.length : null,
    };
  },
});

/** Minimal bounded source for cabinet-tree suspended-switch alert badges. */
export const suspendedSwitchPage = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewNetwork(user);
    const result = await ctx.db
      .query("switches")
      .withIndex("by_tenant_status_code", (q) =>
        q.eq("tenantId", tenantId).eq("status", "suspended"),
      )
      .order("asc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 50),
      });
    return {
      ...result,
      page: result.page.map(({ _id, cabinetId }) => ({ _id, cabinetId })),
    };
  },
});

/** Searchable client options for Network forms; never materializes the directory. */
export const searchClientOptions = query({
  args: {
    q: v.string(),
    selectedIds: v.array(v.id("clients")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    canManageNetwork(user);
    if (args.selectedIds.length > 5)
      throw new Error("Too many selected clients");
    const selected = await Promise.all(
      args.selectedIds.map((id) => ctx.db.get(id)),
    );
    const selectedRows = selected.filter(
      (client): client is NonNullable<typeof client> =>
        Boolean(client && client.tenantId === tenantId),
    );
    const search = args.q.trim();
    const phoneDigits = search.replace(/\D/g, "");
    const isPhoneQuery = /^[+\d\s().-]+$/.test(search);
    const phonePrefix = search.startsWith("+")
      ? `+${phoneDigits}`
      : phoneDigits.startsWith("961")
        ? `+${phoneDigits}`
        : `+961${phoneDigits.replace(/^0+/, "")}`;
    if (search.length < 2 || search.length > 100) {
      return selectedRows.map((client) => ({
        _id: client._id,
        name: client.name,
        family: client.family,
        code: client.code,
        phone: client.phone,
      }));
    }
    const [nameMatches, familyMatches, codeMatches, phoneMatches] =
      await Promise.all([
        /\p{L}/u.test(search)
          ? ctx.db
              .query("clients")
              .withSearchIndex("search_name", (q) =>
                q.search("name", search).eq("tenantId", tenantId),
              )
              .take(15)
          : Promise.resolve([]),
        /\p{L}/u.test(search)
          ? ctx.db
              .query("clients")
              .withSearchIndex("search_family", (q) =>
                q.search("family", search).eq("tenantId", tenantId),
              )
              .take(15)
          : Promise.resolve([]),
        ctx.db
          .query("clients")
          .withIndex("by_tenant_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("code", search.toUpperCase())
              .lt(
                "code",
                `${search.toUpperCase()}${String.fromCharCode(0xffff)}`,
              ),
          )
          .take(15),
        isPhoneQuery && phoneDigits.length >= 2
          ? ctx.db
              .query("clients")
              .withIndex("by_tenant_phone", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .gte("phone", phonePrefix)
                  .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
              )
              .take(15)
          : Promise.resolve([]),
      ]);
    const byId = new Map(
      [
        ...selectedRows,
        ...nameMatches,
        ...familyMatches,
        ...codeMatches,
        ...phoneMatches,
      ]
        .filter(
          (client): client is Doc<"clients"> => client.tenantId === tenantId,
        )
        .map((client) => [client._id, client] as const),
    );
    return [...byId.values()].slice(0, 20).map((client) => ({
      _id: client._id,
      name: client.name,
      family: client.family,
      code: client.code,
      phone: client.phone,
    }));
  },
});

/** Searchable, tenant-scoped cabinet options for Network creation forms. */
export const searchCabinetOptions = query({
  args: {
    q: v.string(),
    kind: v.union(
      v.literal("tv"),
      v.literal("electricity"),
      v.literal("internet"),
    ),
    selectedIds: v.array(v.id("cabinets")),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    canManageNetwork(user);
    if (args.selectedIds.length > 5)
      throw new Error("Too many selected cabinets");

    const selected = await Promise.all(
      args.selectedIds.map((id) => ctx.db.get(id)),
    );
    const selectedRows = selected.filter(
      (cabinet): cabinet is NonNullable<typeof cabinet> =>
        Boolean(
          cabinet &&
          cabinet.tenantId === tenantId &&
          cabinet.kind === args.kind,
        ),
    );
    const search = args.q.trim().toUpperCase();
    if (search.length < 2 || search.length > 100) {
      return selectedRows.map(({ _id, code, name, zone }) => ({
        _id,
        code,
        name,
        zone,
      }));
    }

    const isCodeQuery = /^[A-Z0-9-]+$/.test(search);
    const [codeMatches, nameMatches] = await Promise.all([
      isCodeQuery
        ? search.includes("-")
          ? ctx.db
              .query("cabinets")
              .withIndex("by_tenant_kind_code", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("kind", args.kind)
                  .gte("code", search)
                  .lt("code", `${search}${String.fromCharCode(0xffff)}`),
              )
              .take(20)
          : ctx.db
              .query("cabinets")
              .withSearchIndex("search_code", (q) =>
                q
                  .search("code", search)
                  .eq("tenantId", tenantId)
                  .eq("kind", args.kind),
              )
              .take(20)
        : Promise.resolve([]),
      ctx.db
        .query("cabinets")
        .withSearchIndex("search_name", (q) =>
          q
            .search("name", args.q.trim())
            .eq("tenantId", tenantId)
            .eq("kind", args.kind),
        )
        .take(20),
    ]);
    const byId = new Map(
      [...selectedRows, ...codeMatches, ...nameMatches]
        .filter(
          (cabinet) =>
            cabinet.tenantId === tenantId && cabinet.kind === args.kind,
        )
        .map((cabinet) => [cabinet._id, cabinet] as const),
    );
    return [...byId.values()]
      .slice(0, 20)
      .map(({ _id, code, name, zone }) => ({ _id, code, name, zone }));
  },
});

const priceModeValidator = v.union(
  v.literal("official"),
  v.literal("fixed"),
  v.literal("percent"),
);

export const createTvCable = mutation({
  args: {
    activationDate: v.optional(v.string()),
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
    if (!client || client.tenantId !== tenantId)
      throw new Error("Client not found in your tenant");
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId)
      throw new Error("Cabinet not found in your tenant");
    if (cabinet.kind !== "tv")
      throw new Error("Cable must attach to a TV cabinet");

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("tvCables")
      .withIndex("by_tenant_code", (q) =>
        q.eq("tenantId", tenantId).eq("code", code),
      )
      .unique();
    if (dup) throw new Error(`TV cable code ${code} already exists`);

    assertValidPricing(
      args.priceMode ?? "official",
      args.price,
      args.percentOf,
    );

    const id = await ctx.db.insert("tvCables", {
      tenantId,
      clientId: args.clientId,
      cabinetId: args.cabinetId,
      code,
      price: args.priceMode === "fixed" ? args.price : undefined,
      priceMode: args.priceMode ?? "official",
      percentOf: args.priceMode === "percent" ? args.percentOf : undefined,
      waived: args.waived ?? false,
      activationDate: args.activationDate
        ? validateActivationDate(args.activationDate)
        : undefined,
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
    activationDate: v.optional(v.string()),
    id: v.string(),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    ),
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
    if (args.waived !== undefined) {
      const waiverClient = await ctx.db.get(args.clientId ?? cable.clientId);
      if (!waiverClient || waiverClient.tenantId !== cable.tenantId) {
        throw new Error("Cable client is no longer valid in this tenant");
      }
      if (waiverClient.status === "archived") {
        throw new Error("Billing waivers are unavailable for archived clients");
      }
    }
    if (
      args.expectedCabinetId !== undefined &&
      cable.cabinetId !== args.expectedCabinetId
    ) {
      throw new Error(
        "This cable was moved by another operator. Refresh and try again.",
      );
    }
    const patch: Partial<typeof cable> = {};
    if (args.activationDate !== undefined)
      patch.activationDate = args.activationDate
        ? validateActivationDate(args.activationDate)
        : undefined;
    const pricingChanged =
      args.price !== undefined ||
      args.priceMode !== undefined ||
      args.percentOf !== undefined;
    if (pricingChanged) {
      const nextPriceMode = args.priceMode ?? cable.priceMode ?? "official";
      const nextPrice = args.price ?? cable.price;
      const nextPercent = args.percentOf ?? cable.percentOf;
      assertValidPricing(nextPriceMode, nextPrice, nextPercent);
      if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
      if (nextPriceMode === "fixed") {
        if (args.price !== undefined || args.priceMode !== undefined)
          patch.price = nextPrice;
        patch.percentOf = undefined;
      } else if (nextPriceMode === "percent") {
        if (args.percentOf !== undefined || args.priceMode !== undefined)
          patch.percentOf = nextPercent;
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
      if (cabinet.kind !== "tv")
        throw new Error("Cable must attach to a TV cabinet");
      const client = await ctx.db.get(args.clientId ?? cable.clientId);
      if (!client || client.tenantId !== cable.tenantId) {
        throw new Error("Cable client is no longer valid in this tenant");
      }
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(cableId, patch);

    const changes: string[] = [];
    if (args.activationDate !== undefined) changes.push(`activation date → ${args.activationDate || "full month"}`);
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
    if (
      args.priceMode !== undefined &&
      args.priceMode !== (cable.priceMode ?? "official")
    )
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

/** Tenant-scoped switch details used by the switch detail screen. */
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
    const [cabinet, client] = await Promise.all([
      ctx.db.get(sw.cabinetId),
      ctx.db.get(sw.clientId),
    ]);
    return {
      ...sw,
      cabinetCode: cabinet?.tenantId === tenantId ? cabinet.code : null,
      clientName:
        client?.tenantId === tenantId
          ? `${client.name} ${client.family ?? ""}`.trim()
          : null,
    };
  },
});

/** Single tenant-scoped TV cable lookup for its detail screen. */
export const getTvCable = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    canViewNetwork(user);
    if (!tenantId) return null;
    const cableId = ctx.db.normalizeId("tvCables", args.id);
    if (!cableId) return null;
    const cable = await ctx.db.get(cableId);
    if (!cable || cable.tenantId !== tenantId) return null;
    const [cabinet, client] = await Promise.all([
      ctx.db.get(cable.cabinetId),
      ctx.db.get(cable.clientId),
    ]);
    return {
      ...cable,
      cabinetCode: cabinet?.tenantId === tenantId ? cabinet.code : null,
      clientName:
        client?.tenantId === tenantId
          ? `${client.name} ${client.family ?? ""}`.trim()
          : null,
    };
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
      if (!client || client.userId !== user._id || client.tenantId !== tenantId)
        return [];
      const switches = await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (switches.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy client switch list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return switches.filter((sw) => sw.tenantId === tenantId);
    }

    canViewNetwork(user);

    if (!tenantId) return [];
    if (args.clientId) {
      // SECURITY: staff may only query their own tenant's client — without
      // this, any staff member could list another tenant's switches (meter
      // codes, prices, waived flags) by passing foreign client ids.
      const client = await ctx.db.get(args.clientId);
      if (!client || client.tenantId !== tenantId) return [];
      const switches = await ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", args.clientId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (switches.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy client switch list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return switches.filter((sw) => sw.tenantId === tenantId);
    }
    if (args.cabinetId) {
      const cabinet = await ctx.db.get(args.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId) return [];
      const switches = await ctx.db
        .query("switches")
        .withIndex("by_cabinet", (q) => q.eq("cabinetId", args.cabinetId!))
        .take(MAX_LEGACY_NETWORK_ASSETS + 1);
      if (switches.length > MAX_LEGACY_NETWORK_ASSETS) {
        throw new Error(
          "This legacy cabinet switch list exceeds its safe 1,000-row limit; use a paginated endpoint",
        );
      }
      return switches.filter((sw) => sw.tenantId === tenantId);
    }
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_NETWORK_ASSETS + 1);
    if (switches.length > MAX_LEGACY_NETWORK_ASSETS) {
      throw new Error(
        "This legacy tenant switch list exceeds its safe 1,000-row limit; use switchPage",
      );
    }
    return switches;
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
    if (
      !destination ||
      destination.tenantId !== tenantId ||
      destination.kind !== expectedKind
    ) {
      return [];
    }
    const search = args.search?.trim().toUpperCase();
    const source = args.kind === "cable" ? "tvCables" : "switches";
    const rows = search
      ? await ctx.db
          .query(source)
          .withIndex("by_tenant_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("code", search)
              .lt("code", `${search}\uffff`),
          )
          .take(100)
      : await ctx.db
          .query(source)
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .take(100);
    const candidates = rows
      .filter((row) => row.cabinetId !== args.cabinetId)
      .slice(0, 30);
    return await Promise.all(
      candidates.map(async (row) => {
        const [client, cabinet] = await Promise.all([
          ctx.db.get(row.clientId),
          ctx.db.get(row.cabinetId),
        ]);
        const clientName =
          client?.tenantId === tenantId
            ? `${client.name} ${client.family ?? ""}`
                .replace(/\s+/g, " ")
                .trim()
            : "—";
        return {
          kind: args.kind,
          id: row._id,
          code: row.code,
          meta: "type" in row ? row.type : "TV cable",
          clientName,
          currentCabinetId: row.cabinetId,
          currentCabinetCode:
            cabinet?.tenantId === tenantId ? cabinet.code : "—",
        };
      }),
    );
  },
});

/** Bounded tenant-scoped candidate search for mapping an asset to a client. */
export const clientMappingCandidates = query({
  args: {
    kind: v.union(
      v.literal("cable"),
      v.literal("switch"),
      v.literal("internet"),
    ),
    clientId: v.id("clients"),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    canManageNetwork(user);
    const targetClient = await ctx.db.get(args.clientId);
    if (!targetClient || targetClient.tenantId !== tenantId) return [];

    const search = args.search?.trim().toUpperCase();
    // Avoid loading a tenant-wide candidate page while the operator is still
    // entering a search term. Codes are canonical uppercase prefixes.
    if (search && search.length < 2) return [];
    if (args.kind === "internet") {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const rows = await ctx.db
        .query("internetCables")
        .withIndex("by_tenant_code", (q) => {
          const range = q.eq("tenantId", tenantId);
          return search
            ? range.gte("code", search).lt("code", `${search}\uffff`)
            : range;
        })
        .take(100);
      const candidates = rows
        .filter((row) => row.clientId !== targetClient._id)
        .slice(0, 30);
      return Promise.all(
        candidates.map(async (row) => {
          const [owner, cabinet, plan] = await Promise.all([
            ctx.db.get(row.clientId),
            ctx.db.get(row.cabinetId),
            ctx.db.get(internetPlanForMonth(row, currentMonth)),
          ]);
          return {
            kind: "internet" as const,
            id: row._id,
            code: row.code,
            meta: plan?.tenantId === tenantId ? plan.name : "Internet cable",
            status: row.status,
            clientName:
              owner?.tenantId === tenantId
                ? `${owner.name} ${owner.family ?? ""}`
                    .replace(/\s+/g, " ")
                    .trim()
                : "—",
            currentCabinetCode:
              cabinet?.tenantId === tenantId ? cabinet.code : "—",
          };
        }),
      );
    }
    if (args.kind === "cable") {
      const rows = search
        ? await ctx.db
            .query("tvCables")
            .withIndex("by_tenant_code", (q) =>
              q
                .eq("tenantId", tenantId)
                .gte("code", search)
                .lt("code", `${search}\uffff`),
            )
            .take(100)
        : await ctx.db
            .query("tvCables")
            .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
            .take(100);
      const candidates = rows
        .filter((row) => row.clientId !== targetClient._id)
        .slice(0, 30);
      return Promise.all(
        candidates.map(async (row) => {
          const [owner, cabinet] = await Promise.all([
            ctx.db.get(row.clientId),
            ctx.db.get(row.cabinetId),
          ]);
          return {
            kind: "cable" as const,
            id: row._id,
            code: row.code,
            meta: "TV cable",
            status: row.status,
            clientName:
              owner?.tenantId === tenantId
                ? `${owner.name} ${owner.family ?? ""}`
                    .replace(/\s+/g, " ")
                    .trim()
                : "—",
            currentCabinetCode:
              cabinet?.tenantId === tenantId ? cabinet.code : "—",
          };
        }),
      );
    }
    const rows = search
      ? await ctx.db
          .query("switches")
          .withIndex("by_tenant_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("code", search)
              .lt("code", `${search}\uffff`),
          )
          .take(100)
      : await ctx.db
          .query("switches")
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .take(100);
    const candidates = rows
      .filter((row) => row.clientId !== targetClient._id)
      .slice(0, 30);
    return Promise.all(
      candidates.map(async (row) => {
        const [owner, cabinet] = await Promise.all([
          ctx.db.get(row.clientId),
          ctx.db.get(row.cabinetId),
        ]);
        return {
          kind: "switch" as const,
          id: row._id,
          code: row.code,
          meta: row.type,
          status: row.status,
          clientName:
            owner?.tenantId === tenantId
              ? `${owner.name} ${owner.family ?? ""}`
                  .replace(/\s+/g, " ")
                  .trim()
              : "—",
          currentCabinetCode:
            cabinet?.tenantId === tenantId ? cabinet.code : "—",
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
      .take(MAX_LEGACY_NETWORK_ASSETS + 1);
    if (switches.length > MAX_LEGACY_NETWORK_ASSETS) {
      throw new Error(
        "Legacy suspended-switch counts exceed the 1,000-row limit; use suspendedSwitchPage",
      );
    }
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
    activationDate: v.optional(v.string()),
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
    if (!client || client.tenantId !== tenantId)
      throw new Error("Client not found in your tenant");
    const cabinet = await ctx.db.get(args.cabinetId);
    if (!cabinet || cabinet.tenantId !== tenantId)
      throw new Error("Cabinet not found in your tenant");
    if (cabinet.kind !== "electricity")
      throw new Error("Switch must attach to an electricity cabinet");
    const catalog = await getSwitchTypeCatalog(ctx, tenantId);
    if (!isValidSwitchType(args.type, catalog)) {
      throw new Error(
        "Invalid switch type — add it in Settings → Electricity first",
      );
    }

    const code = args.code.trim().toUpperCase();
    const dup = await ctx.db
      .query("switches")
      .withIndex("by_tenant_code", (q) =>
        q.eq("tenantId", tenantId).eq("code", code),
      )
      .unique();
    if (dup) throw new Error(`Switch code ${code} already exists`);
    assertValidPricing(
      args.priceMode ?? "official",
      args.price,
      args.percentOf,
    );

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
      activationDate: args.activationDate
        ? validateActivationDate(args.activationDate)
        : undefined,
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
    activationDate: v.optional(v.string()),
    id: v.string(),
    cableCode: v.optional(v.string()),
    type: v.optional(v.string()), // canonical label from the tenant's catalog
    billingMode: v.optional(switchBillingModeValidator),
    price: v.optional(v.number()),
    priceMode: v.optional(priceModeValidator),
    percentOf: v.optional(v.number()),
    waived: v.optional(v.boolean()),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    ),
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
    if (args.waived !== undefined) {
      const waiverClient = await ctx.db.get(args.clientId ?? sw.clientId);
      if (!waiverClient || waiverClient.tenantId !== sw.tenantId) {
        throw new Error("Switch client is no longer valid in this tenant");
      }
      if (waiverClient.status === "archived") {
        throw new Error("Billing waivers are unavailable for archived clients");
      }
    }
    if (
      args.expectedCabinetId !== undefined &&
      sw.cabinetId !== args.expectedCabinetId
    ) {
      throw new Error(
        "This switch was moved by another operator. Refresh and try again.",
      );
    }
    // Only validate when the type actually changes: editing other fields of
    // a switch whose stored label predates the tenant's catalog must not be
    // blocked (the label keeps displaying; billing resolves it to 0 until
    // the admin re-adds the type or re-maps the switch).
    if (args.type !== undefined && args.type !== sw.type) {
      const catalog = await getSwitchTypeCatalog(ctx, sw.tenantId);
      if (!isValidSwitchType(args.type, catalog)) {
        throw new Error(
          "Invalid switch type — add it in Settings → Electricity first",
        );
      }
    }
    const patch: Partial<typeof sw> = {};
    if (args.activationDate !== undefined)
      patch.activationDate = args.activationDate
        ? validateActivationDate(args.activationDate)
        : undefined;
    if (args.cableCode !== undefined)
      patch.cableCode = args.cableCode.trim().toUpperCase();
    if (args.type !== undefined) patch.type = args.type;
    if (args.billingMode !== undefined) patch.billingMode = args.billingMode;
    const pricingChanged =
      args.price !== undefined ||
      args.priceMode !== undefined ||
      args.percentOf !== undefined;
    if (pricingChanged) {
      const nextPriceMode = args.priceMode ?? sw.priceMode ?? "official";
      const nextPrice = args.price ?? sw.price;
      const nextPercent = args.percentOf ?? sw.percentOf;
      assertValidPricing(nextPriceMode, nextPrice, nextPercent);
      if (args.priceMode !== undefined) patch.priceMode = args.priceMode;
      if (nextPriceMode === "fixed") {
        if (args.price !== undefined || args.priceMode !== undefined)
          patch.price = nextPrice;
        patch.percentOf = undefined;
      } else if (nextPriceMode === "percent") {
        if (args.percentOf !== undefined || args.priceMode !== undefined)
          patch.percentOf = nextPercent;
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
      if (cabinet.kind !== "electricity")
        throw new Error("Switch must attach to an electricity cabinet");
      const client = await ctx.db.get(args.clientId ?? sw.clientId);
      if (!client || client.tenantId !== sw.tenantId) {
        throw new Error("Switch client is no longer valid in this tenant");
      }
      patch.cabinetId = args.cabinetId;
    }
    await ctx.db.patch(switchId, patch);

    const changes: string[] = [];
    if (args.activationDate !== undefined) changes.push(`activation date → ${args.activationDate || "full month"}`);
    if (args.status !== undefined && args.status !== sw.status)
      changes.push(`status ${sw.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (sw.waived ?? false))
      changes.push(args.waived ? "waived from billing" : "waiver removed");
    if (args.clientId !== undefined && args.clientId !== sw.clientId)
      changes.push("moved to another client");
    if (args.cabinetId !== undefined && args.cabinetId !== sw.cabinetId)
      changes.push("moved to another cabinet");
    if (
      args.cableCode !== undefined &&
      args.cableCode.trim().toUpperCase() !== sw.cableCode
    )
      changes.push(`cable code → ${args.cableCode.trim().toUpperCase()}`);
    if (args.type !== undefined && args.type !== sw.type)
      changes.push(`type ${sw.type} → ${args.type}`);
    if (args.billingMode !== undefined && args.billingMode !== sw.billingMode)
      changes.push(`billing mode → ${args.billingMode}`);
    if (args.price !== undefined && args.price !== sw.price)
      changes.push("price changed");
    if (
      args.priceMode !== undefined &&
      args.priceMode !== (sw.priceMode ?? "official")
    )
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
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden: only admins can delete history");
    }
    const switchId = ctx.db.normalizeId("switches", args.id);
    if (!switchId) return { removed: 0 };
    const sw = await ctx.db.get(switchId);
    if (!sw) return { removed: 0 };
    await requireStaff(ctx, sw.tenantId);
    const events = await ctx.db
      .query("events")
      .withIndex("by_tenant_entity_entityId", (q) =>
        q
          .eq("tenantId", sw.tenantId)
          .eq("entity", "switches")
          .eq("entityId", switchId),
      )
      .take(MAX_SWITCH_HISTORY_EVENTS_TO_CLEAR + 1);
    if (events.length > MAX_SWITCH_HISTORY_EVENTS_TO_CLEAR) {
      throw new Error(
        "Switch history exceeds the safe one-operation clear limit",
      );
    }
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
