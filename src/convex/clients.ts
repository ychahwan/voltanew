import { v } from "convex/values";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  mutation as aggregateMutation,
  internalMutation as aggregateInternalMutation,
} from "./overviewAggregates";
import { mutation, internalMutation } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireStaff,
  requireUser,
  canManageClients,
  canCollect,
  requireRole,
} from "./roles";
import { ROLES } from "./schema";
import {
  collectorAssignedZones,
  firstClientCollectionZone,
  type ClientCollectionZoneReadBudget,
} from "./collectionScope";
import { normalizePhone } from "./auth/phonePassword";
import { audit } from "./events";
import {
  getAuthoritativeClientBalanceBreakdown,
  getAuthoritativeClientBalanceBreakdowns,
  getAuthoritativeClientBalanceSummary,
  MAX_BALANCE_HISTORY_DOCUMENTS,
  type BalanceHistoryReadBudget,
} from "./clientBalance";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import { linkedClientForCustomer } from "./clientAccess";
import { getVerifiedStorageUrl } from "./storageUploads";
import { LIMITS } from "../lib/limits";
import { resolveTenantClientSearch } from "./clientDirectorySearch";
import { sumAmountsInCurrency } from "../lib/billing";

const clientStatus = v.union(
  v.literal("active"),
  v.literal("suspended"),
  v.literal("archived"),
);

const MAX_CLIENT_BALANCE_BATCH_SIZE = 100;
const CLIENT_DIRECTORY_PAGE_SIZE = 100;
// shortcut: cap derived sorts at 1,000 clients; replace with maintained tenant-scoped sort keys if tenants outgrow it.
const MAX_LEGACY_CLIENT_DIRECTORY_ROWS = 1_000;
const MAX_LEGACY_NETWORK_METADATA_ROWS = 2_000;
const CLIENT_NETWORK_ASSET_LIMIT = 50;
const CLIENT_DETAIL_ASSET_LIMIT = 500;
const CUSTOMER_PROFILE_ASSETS_PER_STATUS = 250;

type ClientProfileInput = {
  name: string;
  family?: string;
  address: string;
  building?: string;
  street?: string;
  phone?: string;
};

function requiredClientText(value: string, field: string, maxLength: number) {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} is required`);
  if (normalized.length > maxLength) {
    throw new Error(`${field} must be ${maxLength} characters or fewer`);
  }
  return normalized;
}

function optionalClientText(
  value: string | undefined,
  field: string,
  maxLength: number,
) {
  if (value === undefined) return undefined;
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength) {
    throw new Error(`${field} must be ${maxLength} characters or fewer`);
  }
  return normalized;
}

/** Shared server-side validation for the public and internal client writers. */
export function normalizeClientProfile(input: Partial<ClientProfileInput>) {
  const normalized: Partial<ClientProfileInput> = {};
  if (input.name !== undefined) {
    normalized.name = requiredClientText(
      input.name,
      "Client name",
      LIMITS.name,
    );
  }
  if (input.family !== undefined) {
    normalized.family = optionalClientText(
      input.family,
      "Family name",
      LIMITS.family,
    );
  }
  if (input.address !== undefined) {
    normalized.address = requiredClientText(
      input.address,
      "Address",
      LIMITS.address,
    );
  }
  if (input.building !== undefined) {
    normalized.building = optionalClientText(
      input.building,
      "Building",
      LIMITS.address,
    );
  }
  if (input.street !== undefined) {
    normalized.street = optionalClientText(
      input.street,
      "Street",
      LIMITS.address,
    );
  }
  if (input.phone !== undefined) {
    const phone = optionalClientText(input.phone, "Phone number", LIMITS.phone);
    normalized.phone = phone ? normalizePhone(phone) : undefined;
  }
  return normalized;
}

const clientCodeCounterKey = (tenantId: Id<"tenants">) =>
  `${tenantId}:client_code`;

async function currentClientCodeSequence(
  ctx: Pick<QueryCtx, "db">,
  tenantId: Id<"tenants">,
): Promise<{ counterId?: Id<"counters">; value: number }> {
  const counter = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", clientCodeCounterKey(tenantId)))
    .unique();
  if (counter) {
    if (!Number.isSafeInteger(counter.value) || counter.value < 0) {
      throw new Error("Client code sequence requires review");
    }
    return { counterId: counter._id, value: counter.value };
  }

  const highest = await ctx.db
    .query("clients")
    .withIndex("by_tenant_code", (q) =>
      q.eq("tenantId", tenantId).gte("code", "CL-").lte("code", "CL-\uffff"),
    )
    .order("desc")
    .first();
  const match = highest?.code.match(/^CL-(\d+)$/);
  if (highest && !match) {
    throw new Error(
      "Existing client code sequence requires review before creating more clients",
    );
  }
  const value = match ? Number(match[1]) : 0;
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    (highest !== null && value === 0)
  ) {
    throw new Error(
      "Existing client code sequence requires review before creating more clients",
    );
  }
  return { value };
}

/** Reserve a contiguous tenant client-code range atomically in the mutation. */
export async function reserveClientCodes(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  count: number,
): Promise<string[]> {
  if (!Number.isInteger(count) || count < 1 || count > 500) {
    throw new Error("Client code reservation count is outside the safe range");
  }
  const current = await currentClientCodeSequence(ctx, tenantId);
  const last = current.value + count;
  if (!Number.isSafeInteger(last))
    throw new Error("Client code sequence exceeds safe integer range");
  if (current.counterId) {
    await ctx.db.patch(current.counterId, { value: last });
  } else {
    await ctx.db.insert("counters", {
      key: clientCodeCounterKey(tenantId),
      value: last,
    });
  }
  return Array.from(
    { length: count },
    (_, index) => `CL-${String(current.value + index + 1).padStart(6, "0")}`,
  );
}

async function nextClientCode(
  ctx: Pick<QueryCtx, "db">,
  tenantId: Id<"tenants">,
): Promise<string> {
  const current = await currentClientCodeSequence(ctx, tenantId);
  if (!Number.isSafeInteger(current.value + 1)) {
    throw new Error("Client code sequence exceeds safe integer range");
  }
  return `CL-${String(current.value + 1).padStart(6, "0")}`;
}

function withoutCachedBalance<T extends { balanceDue?: number }>(client: T) {
  const { balanceDue, ...result } = client;
  void balanceDue;
  return result;
}

export const list = query({
  args: {
    search: v.optional(v.string()),
    status: v.optional(clientStatus),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);

    // Customers only ever see their own linked account.
    if (user.role === ROLES.CUSTOMER) {
      if (!tenantId) return [];
      const own = await linkedClientForCustomer(ctx, tenantId, user._id);
      return own ? [withoutCachedBalance(own)] : [];
    }
    canManageClients(user);

    if (!tenantId) return [];
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
    if (clients.length > MAX_LEGACY_CLIENT_DIRECTORY_ROWS) {
      throw new Error(
        "This legacy client list exceeds its safe 1,000-row limit; use directoryPage",
      );
    }
    let filteredClients = clients;
    if (args.status)
      filteredClients = filteredClients.filter((c) => c.status === args.status);
    const search = args.search?.trim().toLowerCase();
    if (search) {
      filteredClients = filteredClients.filter(
        (c) =>
          c.name.toLowerCase().includes(search) ||
          c.code.toLowerCase().includes(search) ||
          c.address.toLowerCase().includes(search),
      );
    }
    return withNetworkMeta(ctx, tenantId, filteredClients);
  },
});

/**
 * Clients joined with their network position (cabinet ids/codes + zone).
 * Same shape as `list` — intended for pickers that filter by cabinet or
 * zone (e.g. the WhatsApp audience picker).
 */
export const withMeta = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) return [];
    const clients = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
    if (clients.length > MAX_LEGACY_CLIENT_DIRECTORY_ROWS) {
      throw new Error(
        "This legacy client metadata list exceeds its safe 1,000-row limit; use directoryPage",
      );
    }
    return withNetworkMeta(ctx, tenantId, clients);
  },
});

const clientDirectoryRowValidator = v.object({
  _id: v.id("clients"),
  _creationTime: v.number(),
  tenantId: v.id("tenants"),
  name: v.string(),
  family: v.optional(v.string()),
  address: v.string(),
  building: v.optional(v.string()),
  street: v.optional(v.string()),
  code: v.string(),
  phone: v.optional(v.string()),
  status: clientStatus,
  userId: v.optional(v.id("users")),
  waived: v.optional(v.boolean()),
  createdAt: v.number(),
  cabinetIds: v.array(v.id("cabinets")),
  cabinetCodes: v.array(v.string()),
  zone: v.optional(v.string()),
  networkMetadataAvailable: v.boolean(),
});

/**
 * Cursor-paginated directory for the Clients screen. Unlike the legacy list
 * query, this never materializes the tenant's entire client, cable, or cabinet
 * table in one request. Network metadata is joined only for this bounded page.
 */
export const directoryPage = query({
  args: {
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    searchField: v.optional(v.union(v.literal("name"), v.literal("family"))),
    zone: v.optional(v.string()),
    cabinetId: v.optional(v.id("cabinets")),
    sortBy: v.optional(
      v.union(
        v.literal("code"),
        v.literal("name"),
        v.literal("phone"),
        v.literal("cabinet"),
        v.literal("zone"),
        v.literal("status"),
        v.literal("balanceDue"),
      ),
    ),
    sortDirection: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("suspended"),
        v.literal("archived"),
      ),
    ),
  },
  returns: paginationResultValidator(clientDirectoryRowValidator),
  handler: async (
    ctx,
    {
      paginationOpts,
      search,
      searchField,
      zone,
      cabinetId,
      sortBy = "code",
      sortDirection = "asc",
      status,
    },
  ) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }

    const pageSize = Math.min(
      Math.max(1, paginationOpts.numItems),
      CLIENT_DIRECTORY_PAGE_SIZE,
    );
    const needle = search?.trim();
    const codePrefix = needle?.toUpperCase();
    const phoneChars = needle?.replace(/[ ().-]/g, "");
    let result: {
      page: Doc<"clients">[];
      isDone: boolean;
      continueCursor: string;
    };
    const customSort =
      sortBy === "cabinet" || sortBy === "zone" || sortBy === "balanceDue";
    let networkByClient:
      | Map<
          Id<"clients">,
          {
            cabinetIds: Id<"cabinets">[];
            cabinetCodes: string[];
            zone?: string;
            available: boolean;
          }
        >
      | undefined;
    const collectCandidates =
      Boolean(needle && needle.length >= 2) ||
      Boolean(zone || cabinetId || customSort);
    if (collectCandidates) {
      let candidates: Doc<"clients">[];
      if (needle && needle.length >= 2) {
        const matches: Doc<"clients">[] = [];
        if (!searchField && codePrefix && /^CL-[A-Z0-9-]*$/.test(codePrefix)) {
          const byCode = status
            ? ctx.db.query("clients").withIndex("by_tenant_status_code", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("status", status)
                  .gte("code", codePrefix)
                  .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
              )
            : ctx.db.query("clients").withIndex("by_tenant_code", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .gte("code", codePrefix)
                  .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
              );
          matches.push(
            ...(await byCode.take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1)),
          );
        }
        if (!searchField && /^\d{3,6}$/.test(needle)) {
          const byCodeToken = await ctx.db
            .query("clients")
            .withSearchIndex("search_code", (q) => {
              const query = q.search("code", needle).eq("tenantId", tenantId);
              return status ? query.eq("status", status) : query;
            })
            .take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
          matches.push(...byCodeToken);
        }
        if (!searchField && phoneChars && /^[+]?\d{2,15}$/.test(phoneChars)) {
          const phonePrefix = phoneChars.startsWith("+")
            ? phoneChars
            : phoneChars.startsWith("961")
              ? `+${phoneChars}`
              : `+961${phoneChars.replace(/^0+/, "")}`;
          const byPhone = status
            ? ctx.db.query("clients").withIndex("by_tenant_status_phone", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("status", status)
                  .gte("phone", phonePrefix)
                  .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
              )
            : ctx.db.query("clients").withIndex("by_tenant_phone", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .gte("phone", phonePrefix)
                  .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
              );
          matches.push(
            ...(await byPhone.take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1)),
          );
        }
        if (!searchField || searchField === "name") {
          const byName = await ctx.db
            .query("clients")
            .withSearchIndex("search_name", (q) => {
              const query = q.search("name", needle).eq("tenantId", tenantId);
              return status ? query.eq("status", status) : query;
            })
            .take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
          matches.push(...byName);
        }
        if (!searchField || searchField === "family") {
          const byFamily = await ctx.db
            .query("clients")
            .withSearchIndex("search_family", (q) => {
              const query = q.search("family", needle).eq("tenantId", tenantId);
              return status ? query.eq("status", status) : query;
            })
            .take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
          matches.push(...byFamily);
        }
        candidates = [
          ...new Map(matches.map((client) => [client._id, client])).values(),
        ];
      } else {
        candidates = await (
          status
            ? ctx.db
                .query("clients")
                .withIndex("by_tenant_status", (q) =>
                  q.eq("tenantId", tenantId).eq("status", status),
                )
            : ctx.db
                .query("clients")
                .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        ).take(MAX_LEGACY_CLIENT_DIRECTORY_ROWS + 1);
      }
      if (candidates.length > MAX_LEGACY_CLIENT_DIRECTORY_ROWS) {
        throw new Error(
          "This client directory operation exceeds its safe 1,000-row limit; refine the search or filters",
        );
      }
      if (zone || cabinetId || sortBy === "cabinet" || sortBy === "zone") {
        const [cables, switches, cabinets] = await Promise.all([
          ctx.db
            .query("tvCables")
            .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
            .take(MAX_LEGACY_NETWORK_METADATA_ROWS + 1),
          ctx.db
            .query("switches")
            .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
            .take(MAX_LEGACY_NETWORK_METADATA_ROWS + 1),
          ctx.db
            .query("cabinets")
            .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
            .take(MAX_LEGACY_NETWORK_METADATA_ROWS + 1),
        ]);
        if (
          cables.length > MAX_LEGACY_NETWORK_METADATA_ROWS ||
          switches.length > MAX_LEGACY_NETWORK_METADATA_ROWS ||
          cabinets.length > MAX_LEGACY_NETWORK_METADATA_ROWS
        ) {
          throw new Error(
            "This client directory operation exceeds the safe network metadata limit",
          );
        }
        const cabinetById = new Map(
          cabinets.map((cabinet) => [cabinet._id, cabinet]),
        );
        const assetsByClient = new Map<
          Id<"clients">,
          Array<{ cabinetId: Id<"cabinets"> }>
        >();
        for (const asset of [...cables, ...switches]) {
          const rows = assetsByClient.get(asset.clientId) ?? [];
          rows.push({ cabinetId: asset.cabinetId });
          assetsByClient.set(asset.clientId, rows);
        }
        networkByClient = new Map(
          candidates.map((client) => {
            const assets = assetsByClient.get(client._id) ?? [];
            const overflow =
              cables.filter((asset) => asset.clientId === client._id).length >
                CLIENT_NETWORK_ASSET_LIMIT ||
              switches.filter((asset) => asset.clientId === client._id).length >
                CLIENT_NETWORK_ASSET_LIMIT;
            const linked = [
              ...new Map(
                assets.map((asset) => [
                  asset.cabinetId,
                  cabinetById.get(asset.cabinetId),
                ]),
              ).values(),
            ]
              .filter((cabinet): cabinet is Doc<"cabinets"> =>
                Boolean(cabinet && cabinet.tenantId === tenantId),
              )
              .sort((left, right) =>
                left.code.localeCompare(right.code, undefined, {
                  numeric: true,
                }),
              );
            return [
              client._id,
              {
                cabinetIds: linked.map((cabinet) => cabinet._id),
                cabinetCodes: [
                  ...new Set(linked.map((cabinet) => cabinet.code)),
                ],
                zone: linked.find((cabinet) => cabinet.zone)?.zone,
                available: !overflow,
              },
            ];
          }),
        );
        if (
          (zone || cabinetId) &&
          [...networkByClient.values()].some((metadata) => !metadata.available)
        ) {
          throw new Error(
            "Network metadata is incomplete; refine the client directory query",
          );
        }
        candidates = candidates.filter((client) => {
          const metadata = networkByClient?.get(client._id);
          return (
            (!zone || metadata?.zone === zone) &&
            (!cabinetId || metadata?.cabinetIds.includes(cabinetId))
          );
        });
      }
      const balanceValues = new Map<Id<"clients">, number>();
      if (sortBy === "balanceDue") {
        const settings = await ctx.db
          .query("settings")
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .first();
        const currency = settings?.currency ?? "USD";
        const rate = settings?.usdToLbpRate ?? 89_000;
        const balances = await getAuthoritativeClientBalanceBreakdowns(
          ctx,
          tenantId,
          candidates.map((client) => client._id),
          { remaining: MAX_BALANCE_HISTORY_DOCUMENTS },
        );
        for (const [clientId, breakdown] of balances) {
          balanceValues.set(
            clientId,
            sumAmountsInCurrency(breakdown, currency, rate),
          );
        }
      }
      const compareText = (left: string, right: string) =>
        left.localeCompare(right, undefined, {
          numeric: true,
          sensitivity: "base",
        });
      candidates.sort((left, right) => {
        const metadataLeft = networkByClient?.get(left._id);
        const metadataRight = networkByClient?.get(right._id);
        let compared =
          sortBy === "name"
            ? compareText(
                `${left.name} ${left.family ?? ""}`,
                `${right.name} ${right.family ?? ""}`,
              )
            : sortBy === "phone"
              ? compareText(left.phone ?? "", right.phone ?? "")
              : sortBy === "status"
                ? compareText(left.status, right.status)
                : sortBy === "cabinet"
                  ? compareText(
                      metadataLeft?.cabinetCodes.join(", ") ?? "",
                      metadataRight?.cabinetCodes.join(", ") ?? "",
                    )
                  : sortBy === "zone"
                    ? compareText(
                        metadataLeft?.zone ?? "",
                        metadataRight?.zone ?? "",
                      )
                    : sortBy === "balanceDue"
                      ? (balanceValues.get(left._id) ?? 0) -
                        (balanceValues.get(right._id) ?? 0)
                      : compareText(left.code, right.code);
        if (!compared)
          compared =
            compareText(left.code, right.code) ||
            String(left._id).localeCompare(String(right._id));
        return sortDirection === "asc" ? compared : -compared;
      });
      const cursorPrefix = "client-directory:";
      const rawOffset = paginationOpts.cursor?.startsWith(cursorPrefix)
        ? Number(paginationOpts.cursor.slice(cursorPrefix.length))
        : 0;
      const offset =
        Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
      const nextOffset = Math.min(offset + pageSize, candidates.length);
      const candidatePage = candidates.slice(offset, nextOffset);
      const page = await Promise.all(
        candidatePage.map(async (client) => {
          const metadata = networkByClient?.get(client._id);
          if (metadata)
            return {
              ...withoutCachedBalance(client),
              cabinetIds: metadata.cabinetIds,
              cabinetCodes: metadata.cabinetCodes,
              zone: metadata.zone,
              networkMetadataAvailable: metadata.available,
            };
          const [clientCables, clientSwitches] = await Promise.all([
            ctx.db
              .query("tvCables")
              .withIndex("by_client", (q) => q.eq("clientId", client._id))
              .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
            ctx.db
              .query("switches")
              .withIndex("by_client", (q) => q.eq("clientId", client._id))
              .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
          ]);
          const overflow =
            clientCables.length > CLIENT_NETWORK_ASSET_LIMIT ||
            clientSwitches.length > CLIENT_NETWORK_ASSET_LIMIT;
          const ids = [
            ...new Set(
              [...clientCables, ...clientSwitches]
                .filter((asset) => asset.tenantId === tenantId)
                .map((asset) => asset.cabinetId),
            ),
          ];
          const linked = overflow
            ? []
            : (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
                (cabinet): cabinet is Doc<"cabinets"> =>
                  Boolean(cabinet && cabinet.tenantId === tenantId),
              );
          return {
            ...withoutCachedBalance(client),
            cabinetIds: linked.map((cabinet) => cabinet._id),
            cabinetCodes: [
              ...new Set(linked.map((cabinet) => cabinet.code)),
            ].sort(),
            zone: linked.find((cabinet) => cabinet.zone)?.zone,
            networkMetadataAvailable: !overflow,
          };
        }),
      );
      return {
        page,
        isDone: nextOffset >= candidates.length,
        continueCursor:
          nextOffset >= candidates.length ? "" : `${cursorPrefix}${nextOffset}`,
      };
    }
    if (codePrefix && /^CL-[A-Z0-9-]*$/.test(codePrefix)) {
      const clientsByCode = status
        ? ctx.db.query("clients").withIndex("by_tenant_status_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .eq("status", status)
              .gte("code", codePrefix)
              .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
          )
        : ctx.db.query("clients").withIndex("by_tenant_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("code", codePrefix)
              .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
          );
      result = await clientsByCode
        .order("asc")
        .paginate({ ...paginationOpts, numItems: pageSize });
    } else if (needle && /^\d{3,6}$/.test(needle)) {
      // Codes such as CL-000123 are tokenized by Convex full-text search,
      // allowing staff to find them by the numeric portion without typing CL-.
      const clientsByCodeToken = ctx.db
        .query("clients")
        .withSearchIndex("search_code", (q) => {
          const searchQuery = q.search("code", needle).eq("tenantId", tenantId);
          return status ? searchQuery.eq("status", status) : searchQuery;
        });
      result = await clientsByCodeToken.paginate({
        ...paginationOpts,
        numItems: pageSize,
      });
    } else if (phoneChars && /^[+]?\d{2,15}$/.test(phoneChars)) {
      const phonePrefix = phoneChars.startsWith("+")
        ? phoneChars
        : phoneChars.startsWith("961")
          ? `+${phoneChars}`
          : `+961${phoneChars.replace(/^0+/, "")}`;
      const clientsByPhone = status
        ? ctx.db.query("clients").withIndex("by_tenant_status_phone", (q) =>
            q
              .eq("tenantId", tenantId)
              .eq("status", status)
              .gte("phone", phonePrefix)
              .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
          )
        : ctx.db.query("clients").withIndex("by_tenant_phone", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("phone", phonePrefix)
              .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
          );
      result = await clientsByPhone
        .order("asc")
        .paginate({ ...paginationOpts, numItems: pageSize });
    } else {
      const index =
        sortBy === "name"
          ? status
            ? "by_tenant_status_name_family"
            : "by_tenant_name_family"
          : sortBy === "phone"
            ? status
              ? "by_tenant_status_phone"
              : "by_tenant_phone"
            : sortBy === "status"
              ? "by_tenant_status"
              : status
                ? "by_tenant_status_code"
                : "by_tenant_code";
      const clientsByScope =
        index === "by_tenant_status_name_family"
          ? ctx.db
              .query("clients")
              .withIndex(index, (q) =>
                q.eq("tenantId", tenantId).eq("status", status!),
              )
          : index === "by_tenant_name_family"
            ? ctx.db
                .query("clients")
                .withIndex(index, (q) => q.eq("tenantId", tenantId))
            : index === "by_tenant_status_phone"
              ? ctx.db
                  .query("clients")
                  .withIndex(index, (q) =>
                    q.eq("tenantId", tenantId).eq("status", status!),
                  )
              : index === "by_tenant_phone"
                ? ctx.db
                    .query("clients")
                    .withIndex(index, (q) => q.eq("tenantId", tenantId))
                : index === "by_tenant_status"
                  ? ctx.db
                      .query("clients")
                      .withIndex(index, (q) =>
                        q.eq("tenantId", tenantId).eq("status", status!),
                      )
                  : index === "by_tenant_status_code"
                    ? ctx.db
                        .query("clients")
                        .withIndex(index, (q) =>
                          q.eq("tenantId", tenantId).eq("status", status!),
                        )
                    : ctx.db
                        .query("clients")
                        .withIndex("by_tenant_code", (q) =>
                          q.eq("tenantId", tenantId),
                        );
      result = await clientsByScope.order(sortDirection).paginate({
        ...paginationOpts,
        numItems: pageSize,
      });
    }
    const page = await Promise.all(
      result.page.map(async (client) => {
        const [cables, switches] = await Promise.all([
          ctx.db
            .query("tvCables")
            .withIndex("by_client", (q) => q.eq("clientId", client._id))
            .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
          ctx.db
            .query("switches")
            .withIndex("by_client", (q) => q.eq("clientId", client._id))
            .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
        ]);
        const assets = [...cables, ...switches].filter(
          (asset) => asset.tenantId === tenantId,
        );
        const overflow =
          cables.length > CLIENT_NETWORK_ASSET_LIMIT ||
          switches.length > CLIENT_NETWORK_ASSET_LIMIT;
        const cabinetIds = [...new Set(assets.map((asset) => asset.cabinetId))];
        const cabinetRows = overflow
          ? []
          : await Promise.all(
              cabinetIds.map((cabinetId) => ctx.db.get(cabinetId)),
            );
        const cabinets = cabinetRows.filter(
          (cabinet): cabinet is NonNullable<typeof cabinet> =>
            Boolean(cabinet && cabinet.tenantId === tenantId),
        );
        return {
          ...withoutCachedBalance(client),
          cabinetIds: cabinets.map((cabinet) => cabinet._id),
          cabinetCodes: [
            ...new Set(cabinets.map((cabinet) => cabinet.code)),
          ].sort(),
          zone: cabinets.find((cabinet) => cabinet?.zone)?.zone,
          networkMetadataAvailable: !overflow,
        };
      }),
    );
    return { ...result, page };
  },
});

/**
 * Resolve an exact client code/phone together with optional network filters.
 * The ordinary directory filters network metadata after a bounded cursor page;
 * this exact lookup lets an operator find a known client directly without
 * advancing through unrelated pages first.
 */
export const findDirectoryMatch = query({
  args: {
    search: v.string(),
    status: v.optional(clientStatus),
    zone: v.optional(v.string()),
    cabinetId: v.optional(v.id("cabinets")),
  },
  returns: v.union(clientDirectoryRowValidator, v.null()),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId || (!args.zone && !args.cabinetId)) return null;

    const search = args.search.trim();
    const isCode = /^CL-[A-Z0-9-]+$/i.test(search);
    const phoneDigits = search.replace(/\D/g, "");
    const isPhone = /^[+\d ().-]+$/.test(search) && phoneDigits.length >= 7;
    if (!isCode && !isPhone) return null;

    const resolved = await resolveTenantClientSearch(ctx, tenantId, search);
    if (resolved.status !== "found") return null;
    const client = resolved.client;
    if (args.status && client.status !== args.status) return null;

    const [cables, switches] = await Promise.all([
      ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", client._id))
        .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
      ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", client._id))
        .take(CLIENT_NETWORK_ASSET_LIMIT + 1),
    ]);
    if (
      cables.length > CLIENT_NETWORK_ASSET_LIMIT ||
      switches.length > CLIENT_NETWORK_ASSET_LIMIT ||
      [...cables, ...switches].some((asset) => asset.tenantId !== tenantId)
    )
      return null;

    const cabinetIds = [
      ...new Set([...cables, ...switches].map((asset) => asset.cabinetId)),
    ];
    const cabinetRows = await Promise.all(
      cabinetIds.map((id) => ctx.db.get(id)),
    );
    if (
      cabinetRows.some((cabinet) => !cabinet || cabinet.tenantId !== tenantId)
    )
      return null;
    const cabinets = cabinetRows.filter(
      (cabinet): cabinet is NonNullable<typeof cabinet> => cabinet !== null,
    );
    const zone = cabinets.find((cabinet) => cabinet.zone)?.zone;
    if (args.zone && zone !== args.zone) return null;
    if (args.cabinetId && !cabinetIds.includes(args.cabinetId)) return null;

    return {
      ...withoutCachedBalance(client),
      cabinetIds,
      cabinetCodes: [
        ...new Set(cabinets.map((cabinet) => cabinet.code)),
      ].sort(),
      zone,
      networkMetadataAvailable: true,
    };
  },
});

/**
 * Join TV cables → cabinets → zones onto client rows so the UI can
 * filter/display by cabinet and distribution zone without client-side
 * joins or extra queries.
 */
async function withNetworkMeta<
  TClient extends { _id: string; balanceDue: number },
>(ctx: QueryCtx, tenantId: Id<"tenants">, clients: TClient[]) {
  const [cables, cabinets] = await Promise.all([
    ctx.db
      .query("tvCables")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_NETWORK_METADATA_ROWS + 1),
    ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_LEGACY_NETWORK_METADATA_ROWS + 1),
  ]);
  if (
    cables.length > MAX_LEGACY_NETWORK_METADATA_ROWS ||
    cabinets.length > MAX_LEGACY_NETWORK_METADATA_ROWS
  ) {
    throw new Error(
      "This legacy network metadata query exceeds its safe 2,000-row limit; use a paginated or search endpoint",
    );
  }
  const cabById = new Map(cabinets.map((cb) => [cb._id, cb]));
  const cablesByClient = new Map<string, typeof cables>();
  for (const cb of cables) {
    const list = cablesByClient.get(cb.clientId) ?? [];
    list.push(cb);
    cablesByClient.set(cb.clientId, list);
  }
  return clients.map((c) => {
    const cabs = (cablesByClient.get(c._id) ?? [])
      .map((cb) => cabById.get(cb.cabinetId))
      .filter((cb): cb is (typeof cabinets)[number] => !!cb);
    const zone = cabs.find((cb) => cb.zone)?.zone;
    return {
      ...withoutCachedBalance(c),
      cabinetIds: [...new Set(cabs.map((cb) => cb._id))],
      cabinetCodes: [...new Set(cabs.map((cb) => cb.code))].sort(),
      zone: zone ?? undefined,
    };
  });
}

/** Read canonical balances for the current directory page with one bounded
 * history-read budget shared across all requested clients. */

export const balancesForPage = query({
  args: { clientIds: v.array(v.id("clients")) },
  returns: v.array(
    v.object({
      clientId: v.id("clients"),
      byCurrency: v.union(
        v.array(v.object({ currency: v.string(), amount: v.number() })),
        v.null(),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) return [];
    if (args.clientIds.length > MAX_CLIENT_BALANCE_BATCH_SIZE) {
      throw new Error(
        `At most ${MAX_CLIENT_BALANCE_BATCH_SIZE} client balances can be requested at once`,
      );
    }
    if (new Set(args.clientIds).size !== args.clientIds.length) {
      throw new Error("Duplicate client IDs are not allowed");
    }

    const budget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    const rows: Array<{
      clientId: Id<"clients">;
      byCurrency: { currency: string; amount: number }[] | null;
    }> = [];
    let historyUnavailable = false;
    for (const clientId of args.clientIds) {
      const client = await ctx.db.get(clientId);
      if (!client || client.tenantId !== tenantId) {
        rows.push({ clientId, byCurrency: null });
        continue;
      }
      if (historyUnavailable) {
        rows.push({ clientId, byCurrency: null });
        continue;
      }
      try {
        rows.push({
          clientId,
          byCurrency: await getAuthoritativeClientBalanceBreakdown(
            ctx,
            tenantId,
            clientId,
            budget,
          ),
        });
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes(
            "history exceeds the safe reconciliation limit",
          ) ||
            error.message.startsWith("Cannot calculate balance:"))
        ) {
          historyUnavailable =
            budget.remaining === 0 || error.message.includes("history exceeds");
          rows.push({ clientId, byCurrency: null });
          continue;
        }
        throw error;
      }
    }
    return rows;
  },
});

/**
 * Client profile for the customer-portal home (mobile). Returns the linked
 * client's service types (TV cable and/or electricity switch) and a derived
 * connection status with the strictest-first cascade:
 *   1. tenant stationStatus offline/maintenance → down/maintenance
 *   2. any assigned cabinet offline/maintenance → down/maintenance
 *   3. every active service row suspended → down
 *   4. otherwise up
 * All data is tenant-scoped and the customer may only read their own account.
 */
export const myProfile = query({
  args: {},
  handler: async (ctx) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) return null;
    if (!tenantId) return null;
    const client = await linkedClientForCustomer(ctx, tenantId, user._id);
    if (!client) return null;

    const clientSummary = {
      _id: client._id,
      code: client.code,
      name: client.name,
      family: client.family,
      address: client.address,
      status: client.status,
    };
    const [
      settings,
      activeCables,
      suspendedCables,
      archivedCables,
      activeSwitches,
      suspendedSwitches,
      archivedSwitches,
    ] = await Promise.all([
      ctx.db
        .query("settings")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .first(),
      ctx.db
        .query("tvCables")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "active"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
      ctx.db
        .query("tvCables")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "suspended"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
      ctx.db
        .query("tvCables")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "archived"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
      ctx.db
        .query("switches")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "active"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
      ctx.db
        .query("switches")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "suspended"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
      ctx.db
        .query("switches")
        .withIndex("by_client_status", (q) =>
          q.eq("clientId", client._id).eq("status", "archived"),
        )
        .take(CUSTOMER_PROFILE_ASSETS_PER_STATUS + 1),
    ]);
    const serviceRows = [
      ...activeCables,
      ...suspendedCables,
      ...activeSwitches,
      ...suspendedSwitches,
    ];
    const allAssetRows = [
      ...activeCables,
      ...suspendedCables,
      ...archivedCables,
      ...activeSwitches,
      ...suspendedSwitches,
      ...archivedSwitches,
    ];
    if (
      activeCables.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      suspendedCables.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      archivedCables.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      activeSwitches.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      suspendedSwitches.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      archivedSwitches.length > CUSTOMER_PROFILE_ASSETS_PER_STATUS ||
      allAssetRows.some(
        (row) => row.tenantId !== tenantId || row.clientId !== client._id,
      )
    ) {
      return { unavailable: true as const, client: clientSummary };
    }
    const cables = [...activeCables, ...suspendedCables];
    const switches = [...activeSwitches, ...suspendedSwitches];
    const cabinetIds = [...new Set(serviceRows.map((row) => row.cabinetId))];
    const cabinets = await Promise.all(
      cabinetIds.map((cabinetId) => ctx.db.get(cabinetId)),
    );
    if (cabinets.some((cabinet) => !cabinet || cabinet.tenantId !== tenantId)) {
      return { unavailable: true as const, client: clientSummary };
    }

    const hasCable = cables.length > 0;
    const hasElectricity = switches.length > 0;

    const validCabinets = cabinets.filter(
      (cabinet): cabinet is NonNullable<typeof cabinet> => cabinet !== null,
    );
    const cabById = new Map(
      validCabinets.map((cabinet) => [cabinet._id, cabinet] as const),
    );
    const station = settings?.stationStatus ?? "operational";

    // Tenant-level outage dominates, then any cabinet the client's services
    // hang from, then the per-service (switch/cable) suspended state.
    let status: "up" | "down" | "maintenance" = "up";
    if (station === "offline") status = "down";
    else if (station === "maintenance") status = "maintenance";
    if (status === "up") {
      const relevantCabs = [
        ...cables.map((c) => cabById.get(c.cabinetId)),
        ...switches.map((s) => cabById.get(s.cabinetId)),
      ].filter((c): c is NonNullable<typeof c> => !!c);
      if (relevantCabs.some((c) => c.status === "offline")) status = "down";
      else if (relevantCabs.some((c) => c.status === "maintenance"))
        status = "maintenance";
    }
    if (status === "up") {
      const anyActive = hasCable || hasElectricity;
      const allSuspended =
        anyActive &&
        (!hasCable || activeCables.length === 0) &&
        (!hasElectricity || activeSwitches.length === 0);
      if (allSuspended) status = "down";
    }

    // Per-service status follows the same cascade scoped to that service:
    // tenant outage → that service's cabinet → that service's own rows.
    const serviceStatus = (
      rows: (typeof cables)[number][] | (typeof switches)[number][],
    ): "up" | "down" | "maintenance" => {
      if (rows.length === 0) return "down"; // service not present
      if (station === "offline") return "down";
      if (station === "maintenance") return "maintenance";
      const cabs = rows
        .map((r) => cabById.get(r.cabinetId))
        .filter((c): c is NonNullable<typeof c> => !!c);
      if (cabs.some((c) => c.status === "offline")) return "down";
      if (cabs.some((c) => c.status === "maintenance")) return "maintenance";
      if (rows.every((r) => r.status === "suspended")) return "down";
      return "up";
    };

    return {
      client: clientSummary,
      tvCableCount:
        activeCables.length + suspendedCables.length + archivedCables.length,
      switchCount:
        activeSwitches.length +
        suspendedSwitches.length +
        archivedSwitches.length,
      services: { cable: hasCable, electricity: hasElectricity },
      serviceStatus: {
        cable: serviceStatus(cables),
        electricity: serviceStatus(switches),
      },
      networkStatus: status,
    };
  },
});

export const get = query({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) return null;
    if (user.role === ROLES.CUSTOMER) {
      return client.userId === user._id && client.tenantId === tenantId
        ? withoutCachedBalance(client)
        : null;
    }
    if (!tenantId || client.tenantId !== tenantId) return null;
    return withoutCachedBalance(client);
  },
});

/** Read a current client balance from bill/payment history. Customer callers
 * are limited to their linked client; staff callers are limited to their
 * active tenant. Oversized or invalid legacy history never falls back to the
 * denormalized client cache. */
export const balance = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) canManageClients(user);
    const client = await ctx.db.get(args.clientId);
    if (!client) return null;

    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId)
        return null;
    } else {
      if (!tenantId || client.tenantId !== tenantId) return null;
    }

    try {
      const summary = await getAuthoritativeClientBalanceSummary(
        ctx,
        client.tenantId,
        client._id,
      );
      return {
        status: "available" as const,
        ...summary,
      };
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes(
          "history exceeds the safe reconciliation limit",
        ) ||
          error.message.startsWith("Cannot calculate balance:"))
      ) {
        return { status: "unavailable" as const };
      }
      throw error;
    }
  },
});

/** Paginated meter history for the authenticated customer's own account or an
 * authorized staff client's detail page. Customer photos are returned only
 * for approved AI readings linked to that customer's own switch. */
export const readingsPage = query({
  args: {
    clientId: v.id("clients"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) canManageClients(user);
    const client = await ctx.db.get(args.clientId);
    if (!client) return { page: [], isDone: true, continueCursor: "" };
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
    } else {
      if (!tenantId || client.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
    }

    const result = await ctx.db
      .query("readings")
      .withIndex("by_client_period", (q) => q.eq("clientId", client._id))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 25)),
      });
    if (
      result.page.some(
        (reading) =>
          reading.tenantId !== client.tenantId ||
          reading.clientId !== client._id,
      )
    ) {
      throw new Error(
        "Reading history contains an inconsistent tenant or client link",
      );
    }

    const page = await Promise.all(
      result.page.map(async (reading) => {
        const networkSwitch = await ctx.db.get(reading.switchId);
        if (networkSwitch && networkSwitch.tenantId !== client.tenantId) {
          throw new Error(
            "Reading history contains a foreign-tenant switch link",
          );
        }
        let imageUrl: string | null = null;
        if (
          reading.via === "ai" &&
          reading.uploadId &&
          networkSwitch?.tenantId === client.tenantId &&
          networkSwitch.clientId === client._id
        ) {
          const upload = await ctx.db.get(reading.uploadId);
          if (
            upload &&
            upload.tenantId === client.tenantId &&
            upload.year === reading.year &&
            upload.month === reading.month &&
            upload.cabinetId === networkSwitch.cabinetId &&
            upload.proposals?.some(
              (proposal) =>
                proposal.status === "approved" &&
                proposal.readingId === reading._id &&
                proposal.switchId === reading.switchId,
            )
          ) {
            const cabinet = await ctx.db.get(upload.cabinetId);
            if (cabinet?.tenantId === client.tenantId) {
              imageUrl = await getVerifiedStorageUrl(ctx, {
                storageId: upload.storageId,
                tenantId: client.tenantId,
                kind: "meterPhoto",
              });
            }
          }
        }
        return {
          _id: reading._id,
          year: reading.year,
          month: reading.month,
          switchCode:
            networkSwitch?.tenantId === client.tenantId
              ? networkSwitch.code
              : "—",
          prevValue: reading.prevValue,
          currValue: reading.currValue,
          kwh: reading.kwh,
          via: reading.via ?? "manual",
          imageUrl,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Paginated payment history. Each visible row is checked against its bill so
 * inconsistent legacy links cannot present foreign or misleading money. */
export const paymentHistoryPage = query({
  args: {
    clientId: v.id("clients"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) canManageClients(user);
    const client = await ctx.db.get(args.clientId);
    if (!client) return { page: [], isDone: true, continueCursor: "" };
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
    } else {
      if (!tenantId || client.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
    }

    const result = await ctx.db
      .query("payments")
      .withIndex("by_client_tenant_createdAt", (q) =>
        q.eq("clientId", client._id).eq("tenantId", client.tenantId),
      )
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 25)),
      });
    const page = [];
    for (const payment of result.page) {
      if (
        payment.clientId !== client._id ||
        payment.tenantId !== client.tenantId ||
        !Number.isSafeInteger(payment.amount) ||
        payment.amount <= 0
      ) {
        throw new Error(
          "Payment history contains an invalid client, tenant, or amount",
        );
      }
      if (user.role === ROLES.CUSTOMER && payment.status === "rejected")
        continue;
      const bill = await ctx.db.get(payment.billId);
      if (
        !bill ||
        bill.tenantId !== client.tenantId ||
        bill.clientId !== client._id ||
        bill.currency !== payment.currency
      ) {
        throw new Error(
          "Payment history contains an inconsistent bill relationship",
        );
      }
      page.push(payment);
    }
    return { ...result, page };
  },
});

/**
 * Client detail shell: client, attached service assets, and linked portal user.
 * Meter and payment histories are loaded through the paginated endpoints above;
 * bill rows come from the paginated bills.listForClientWithStatePage query.
 */
export const detail = query({
  // Route params are untrusted strings; normalize server-side so malformed
  // URLs return the same not-found state as nonexistent client IDs.
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER) canManageClients(user);
    const clientId = ctx.db.normalizeId("clients", args.id);
    if (!clientId) return null;
    const client = await ctx.db.get(clientId);
    if (!client) return null;
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId)
        return null;
    } else if (client.tenantId !== tenantId) {
      return null;
    }

    const [cableRows, switchRows] = await Promise.all([
      ctx.db
        .query("tvCables")
        .withIndex("by_client", (q) => q.eq("clientId", client._id))
        .take(CLIENT_DETAIL_ASSET_LIMIT + 1),
      ctx.db
        .query("switches")
        .withIndex("by_client", (q) => q.eq("clientId", client._id))
        .take(CLIENT_DETAIL_ASSET_LIMIT + 1),
    ]);
    if (
      cableRows.length > CLIENT_DETAIL_ASSET_LIMIT ||
      switchRows.length > CLIENT_DETAIL_ASSET_LIMIT
    ) {
      throw new Error(
        "Client service asset history exceeds the safe detail limit",
      );
    }
    const cables = cableRows.filter((row) => row.tenantId === client.tenantId);
    const switches = switchRows.filter(
      (row) => row.tenantId === client.tenantId,
    );

    // Direct read — the previous global users-table scan (by phone index,
    // ALL tenants) only ever needed this one row and could hit the read cap.
    const linkedUserRow = client.userId
      ? await ctx.db.get(client.userId)
      : null;
    const linkedUser =
      linkedUserRow?.tenantId === client.tenantId ? linkedUserRow : null;

    return {
      client: withoutCachedBalance(client),
      linkedUser: linkedUser
        ? {
            _id: linkedUser._id,
            name: linkedUser.name,
            phone: linkedUser.phone,
          }
        : null,
      cables: cables.sort((a, b) => a.code.localeCompare(b.code)),
      switches: switches.sort((a, b) => a.code.localeCompare(b.code)),
      counts: {
        cables: cables.length,
        switches: switches.length,
      },
    };
  },
});

/** Clear only the client detail's visible audit timeline; financial and
 * operational records are retained. The deletion itself is audited. */
export const clearHistory = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
    const clientId = ctx.db.normalizeId("clients", args.id);
    if (!clientId) return { removed: 0 };
    const client = await ctx.db.get(clientId);
    if (!client || client.tenantId !== tenantId) return { removed: 0 };

    // Clear the client timeline without deleting infrastructure audit rows.
    // Asset events carry a client association so it can be detached while
    // preserving the asset's own history and any earlier assignment history.
    const maxEvents = 5_000;
    const directEvents = await ctx.db
      .query("events")
      .withIndex("by_tenant_entity_entityId", (q) =>
        q.eq("tenantId", client.tenantId).eq("entity", "clients").eq("entityId", clientId),
      )
      .take(maxEvents + 1);
    if (directEvents.length > maxEvents) {
      throw new Error(
        "Client history is too large to clear safely in one operation",
      );
    }
    const eventIds: Id<"events">[] = directEvents
      .filter((event) => event.tenantId === client.tenantId)
      .map((event) => event._id);
    let timelineEntriesCleared = eventIds.length;
    let scannedEvents = directEvents.length;
    for (const entity of ["tvCables", "switches"] as const) {
      const remaining = maxEvents - scannedEvents;
      const rows = await ctx.db
        .query("events")
        .withIndex("by_tenant_client_entity", (q) =>
          q.eq("tenantId", client.tenantId).eq("clientId", clientId).eq("entity", entity),
        )
        .take(remaining + 1);
      if (rows.length > remaining) {
        throw new Error(
          "Client history is too large to clear safely in one operation",
        );
      }
      scannedEvents += rows.length;
      for (const event of rows) {
        if (event.tenantId === client.tenantId) {
          await ctx.db.patch(event._id, { clientId: undefined });
          timelineEntriesCleared++;
        }
      }
    }

    for (const eventId of eventIds) await ctx.db.delete(eventId);

    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.history_cleared",
      entity: "clients",
      entityId: clientId,
      clientId,
      actorId: user._id,
      summary: `History cleared for client ${client.code}; ${timelineEntriesCleared} timeline entr${timelineEntriesCleared === 1 ? "y" : "ies"} cleared`,
    });
    return { removed: timelineEntriesCleared };
  },
});

export const nextCode = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canManageClients(user);
    if (!tenantId) return "CL-000001";
    return nextClientCode(ctx, tenantId);
  },
});

export const create = aggregateMutation({
  args: {
    name: v.string(),
    family: v.optional(v.string()),
    address: v.string(),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
    phone: v.optional(v.string()),
    waived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");
    const name = requiredClientText(args.name, "Client name", LIMITS.name);
    const address = requiredClientText(args.address, "Address", LIMITS.address);
    const profile = normalizeClientProfile(args);

    const [code] = await reserveClientCodes(ctx, tenantId, 1);
    if (!code) throw new Error("Unable to reserve client code");

    const id = await ctx.db.insert("clients", {
      tenantId,
      name,
      family: profile.family,
      address,
      building: profile.building,
      street: profile.street,
      phone: profile.phone,
      code,
      status: "active",
      waived: args.waived ?? false,
      balanceDue: 0,
      createdAt: Date.now(),
    });
    await audit(ctx, {
      tenantId,
      type: "client.created",
      entity: "clients",
      entityId: id,
      actorId: user._id,
      clientId: id,
      summary: `Client ${code} (${name}${profile.family ? ` ${profile.family}` : ""}) added`,
    });
    return id;
  },
});

export const update = aggregateMutation({
  args: {
    id: v.id("clients"),
    name: v.optional(v.string()),
    family: v.optional(v.string()),
    address: v.optional(v.string()),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
    phone: v.optional(v.string()),
    status: v.optional(clientStatus),
    waived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const isAdmin =
      user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
    if (args.status === "archived" && !isAdmin) {
      throw new Error("Forbidden: only admins can archive clients");
    }
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);
    if (client.status === "archived" && args.status === "active" && !isAdmin) {
      throw new Error("Forbidden: only admins can reactivate archived clients");
    }
    if (
      args.waived !== undefined &&
      (client.status === "archived" || args.status === "archived")
    ) {
      throw new Error("Billing waivers are unavailable for archived clients");
    }

    const patch: Partial<typeof client> = normalizeClientProfile(args);
    if (args.status !== undefined) patch.status = args.status;
    if (args.waived !== undefined) patch.waived = args.waived;
    await ctx.db.patch(args.id, patch);

    const changes: string[] = [];
    if (args.status !== undefined && args.status !== client.status)
      changes.push(`status ${client.status} → ${args.status}`);
    if (args.waived !== undefined && args.waived !== (client.waived ?? false))
      changes.push(args.waived ? "payments waived" : "waiver removed");
    if (patch.name !== undefined && patch.name !== client.name)
      changes.push(`renamed "${client.name}" → "${patch.name}"`);
    if (args.phone !== undefined) changes.push("contact info updated");
    if (
      args.address !== undefined ||
      args.building !== undefined ||
      args.street !== undefined
    )
      changes.push("address updated");
    if (changes.length > 0) {
      await audit(ctx, {
        tenantId: client.tenantId,
        type:
          args.status !== undefined && args.status !== client.status
            ? "client.status_changed"
            : "client.updated",
        entity: "clients",
        entityId: args.id,
        actorId: user._id,
        clientId: args.id,
        summary: `Client ${client.code}: ${changes.join(", ")}`,
      });
    }
  },
});

export const remove = aggregateMutation({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (
      user.role !== ROLES.TENANT_ADMIN &&
      user.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Forbidden: only admins can delete clients");
    }
    const client = await ctx.db.get(args.id);
    if (!client) return;
    await requireStaff(ctx, client.tenantId);

    // Soft-archive policy: keep billing history intact.
    await ctx.db.patch(args.id, { status: "archived" });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.removed",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: `Client ${client.code} archived (soft delete)`,
    });
  },
});

/** Internal: create a client without permission checks (demo seeding). */
export const createInternal = aggregateInternalMutation({
  args: {
    tenantId: v.id("tenants"),
    name: v.string(),
    family: v.optional(v.string()),
    address: v.string(),
    building: v.optional(v.string()),
    street: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const name = requiredClientText(args.name, "Client name", LIMITS.name);
    const address = requiredClientText(args.address, "Address", LIMITS.address);
    const profile = normalizeClientProfile(args);
    const [code] = await reserveClientCodes(ctx, args.tenantId, 1);
    if (!code) throw new Error("Unable to reserve client code");
    return await ctx.db.insert("clients", {
      tenantId: args.tenantId,
      name,
      family: profile.family,
      address,
      building: profile.building,
      street: profile.street,
      code,
      status: "active",
      balanceDue: 0,
      createdAt: Date.now(),
    });
  },
});

/** Internal: link a portal user to a client (demo seeding). */
export const linkUserInternal = internalMutation({
  args: { clientId: v.id("clients"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const client = await ctx.db.get(args.clientId);
    if (!client) throw new Error("Client not found");
    const target = await ctx.db.get(args.userId);
    if (!target) throw new Error("Customer account not found");
    if (target.role !== ROLES.CUSTOMER || target.tenantId !== client.tenantId) {
      throw new Error("Customer account must already belong to this tenant");
    }
    const existingClients = await ctx.db
      .query("clients")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(2);
    if (existingClients.some((existing) => existing._id !== client._id)) {
      throw new Error("Customer account is already linked to another client");
    }
    await ctx.db.patch(args.clientId, { userId: args.userId });
  },
});
/**
 * Fast client lookup for the mobile collection workflow: indexed name/family
 * search, plus tenant-scoped code and normalized-phone prefixes. Returns a
 * small collection-specific projection (max 8 rows), not a client directory.
 */
export const quickSearch = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return { available: true, results: [] };
    canCollect(user);
    if (!tenantId) return { available: true, results: [] };
    const needle = args.q.trim();
    if (needle.length < 2 || needle.length > 100) {
      return { available: true, results: [] };
    }
    const codePrefix = needle.toUpperCase();
    const phoneDigits = needle.replace(/\D/g, "");
    const isPhoneQuery = /^[+\d\s().-]+$/.test(needle);
    const includeTextSearch = /\p{L}/u.test(needle);
    const phonePrefix = needle.startsWith("+")
      ? `+${phoneDigits}`
      : phoneDigits.startsWith("961")
        ? `+${phoneDigits}`
        : `+961${phoneDigits.replace(/^0+/, "")}`;

    // Bound each indexed candidate source; never scan the tenant directory on
    // every mobile keystroke. Search-index queries are tenant-filtered, while
    // code and phone use compound tenant-prefix indexes.
    const [nameMatches, familyMatches, codeMatches, phoneMatches] =
      await Promise.all([
        includeTextSearch
          ? ctx.db
              .query("clients")
              .withSearchIndex("search_name", (q) =>
                q.search("name", needle).eq("tenantId", tenantId),
              )
              .take(20)
          : Promise.resolve([]),
        includeTextSearch
          ? ctx.db
              .query("clients")
              .withSearchIndex("search_family", (q) =>
                q.search("family", needle).eq("tenantId", tenantId),
              )
              .take(20)
          : Promise.resolve([]),
        ctx.db
          .query("clients")
          .withIndex("by_tenant_code", (q) =>
            q
              .eq("tenantId", tenantId)
              .gte("code", codePrefix)
              .lt("code", `${codePrefix}${String.fromCharCode(0xffff)}`),
          )
          .take(20),
        isPhoneQuery && phoneDigits.length >= 2
          ? ctx.db
              .query("clients")
              .withIndex("by_tenant_phone", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .gte("phone", phonePrefix)
                  .lt("phone", `${phonePrefix}${String.fromCharCode(0xffff)}`),
              )
              .take(20)
          : Promise.resolve([]),
      ]);
    const candidates = new Map(
      [...nameMatches, ...familyMatches, ...codeMatches, ...phoneMatches]
        .filter((client) => client.tenantId === tenantId)
        .map((client) => [client._id, client] as const),
    );
    const searchTerms = needle.toLowerCase().split(/\s+/);
    let scopedCandidates = [...candidates.values()].filter((client) => {
      if (client.status === "archived") return false;
      const hay = [
        client.name,
        client.family ?? "",
        client.code,
        client.phone ?? "",
      ]
        .join(" ")
        .toLowerCase();
      const textMatch = searchTerms.every((part) => hay.includes(part));
      const phoneMatch =
        isPhoneQuery &&
        phoneDigits.length >= 2 &&
        client.phone?.startsWith(phonePrefix);
      return textMatch || phoneMatch;
    });
    if (user.role === ROLES.COLLECTOR) {
      const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!assigned.available) return { available: false, results: [] };
      if (assigned.zones.length > 0) {
        const assignedZones = new Set(assigned.zones);
        const orderedCandidates = scopedCandidates.sort((a, b) =>
          a.name.localeCompare(b.name),
        );
        const readBudget: ClientCollectionZoneReadBudget = {
          assetsRemaining: MAX_LEGACY_NETWORK_METADATA_ROWS,
          cabinetsRemaining: MAX_LEGACY_NETWORK_METADATA_ROWS,
        };
        const inZone: typeof scopedCandidates = [];
        try {
          for (const client of orderedCandidates) {
            const zone = await firstClientCollectionZone(
              ctx,
              tenantId,
              client._id,
              readBudget,
            );
            if (zone !== undefined && assignedZones.has(zone)) inZone.push(client);
            if (inZone.length === 8) break;
          }
        } catch (error) {
          // A partial candidate set could omit an in-zone result. Return an
          // explicit unavailable state instead of presenting false emptiness
          // or an incomplete match list.
          if (
            error instanceof Error &&
            /safe read budget|safe collector authorization limit|inconsistent tenant reference|invalid cabinet reference/i.test(
              error.message,
            )
          ) {
            return { available: false, results: [] };
          }
          throw error;
        }
        scopedCandidates = inZone;
      }
    }
    const matches = scopedCandidates
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 8);
    const balanceBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    let historyUnavailable = false;
    const results = [];
    for (const client of matches) {
      let balanceByCurrency: { currency: string; amount: number }[] | null =
        null;
      if (!historyUnavailable) {
        try {
          balanceByCurrency = await getAuthoritativeClientBalanceBreakdown(
            ctx,
            tenantId,
            client._id,
            balanceBudget,
          );
        } catch (error) {
          balanceByCurrency = null;
          if (
            error instanceof Error &&
            error.message.includes(
              "history exceeds the safe reconciliation limit",
            )
          ) {
            // Do not fall back to the denormalized value. Once the bounded
            // aggregate read budget is exhausted, remaining matches are
            // returned with an explicit unavailable balance.
            historyUnavailable = true;
          } else if (
            !(
              error instanceof Error &&
              error.message.startsWith("Cannot calculate balance:")
            )
          ) {
            throw error;
          }
        }
      }
      results.push({
        _id: client._id,
        code: client.code,
        name: client.name,
        family: client.family,
        phone: client.phone,
        balanceByCurrency,
        status: client.status,
      });
    }
    return { available: true, results };
  },
});

/** Link a customer-portal user (by phone) to this client account (office/admin). */
export const linkUser = mutation({
  args: { id: v.id("clients"), phone: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);

    const phone = normalizePhone(args.phone);
    const target = await ctx.db
      .query("users")
      .withIndex("phone", (q) => q.eq("phone", phone))
      .unique();
    // Do not let a tenant operator use this global phone index to discover
    // whether an account belongs to another workspace.
    if (!target || target.tenantId !== client.tenantId) {
      throw new Error(
        "No eligible customer account is available in this workspace; verify the phone or create a customer account here first",
      );
    }
    if (target.role !== ROLES.CUSTOMER) {
      throw new Error(
        "Only customer accounts can be linked as client portal accounts",
      );
    }
    const existingClients = await ctx.db
      .query("clients")
      .withIndex("by_user", (q) => q.eq("userId", target._id))
      .take(2);
    if (existingClients.some((existing) => existing._id !== client._id)) {
      throw new Error(
        "This customer account is already linked to another client",
      );
    }

    // Keep the role immutable here. Linking a portal identity must never
    // downgrade a staff account; user lifecycle changes belong in Users.
    await ctx.db.patch(args.id, { userId: target._id });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.portal_linked",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: "Portal account linked",
    });
  },
});

/** Remove the portal-user link from a client (the user account is kept). */
export const unlinkUser = mutation({
  args: { id: v.id("clients") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageClients(user);
    const client = await ctx.db.get(args.id);
    if (!client) throw new Error("Client not found");
    await requireStaff(ctx, client.tenantId);
    if (!client.userId)
      throw new Error("This client has no linked portal user");
    await ctx.db.patch(args.id, { userId: undefined });
    await audit(ctx, {
      tenantId: client.tenantId,
      type: "client.portal_unlinked",
      entity: "clients",
      entityId: args.id,
      actorId: user._id,
      clientId: args.id,
      summary: `Portal account unlinked`,
    });
  },
});
