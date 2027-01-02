import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation, internalMutation } from "./overviewAggregates";
import { countTenantReadingPeriod } from "./overviewAggregates";
import { readingPeriodCountsReady } from "./rollupStatus";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireUser,
  canRecordReadings,
  canViewReadings,
  canManageClients,
  requireStaff,
} from "./roles";
import { ROLES } from "./schema";
import { audit } from "./events";
import { calculateReadingChain } from "../lib/reading-chain";
import {
  MAX_RECENT_READING_ROWS,
  summarizeRecentReadings,
} from "../lib/recent-reading-summary";

interface ReadingWriteInput {
  tenantId: Id<"tenants">;
  switchId: Id<"switches">;
  clientId: Id<"clients">;
  year: number;
  month: number;
  currValue: number;
  recordedBy: Id<"users">;
  via?: "manual" | "ai";
  uploadId?: Id<"uploads">;
  allowUpdate?: boolean;
  /** Preloaded inside the same mutation to avoid a second history read. */
  existingRows?: Doc<"readings">[];
}

export const MAX_READING_CHAIN_ROWS = 1_000;
export const MAX_IMPORT_CHAIN_READ_ROWS = 8_000;
export const MAX_IMPORT_WRITE_BUDGET = 7_000;
const LEGACY_PERIOD_LIST_LIMIT = 250;
const MAX_READING_DIRECTORY_ROWS = 1_000;

async function readingsMatchingSearch(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
  search: string,
): Promise<{
  readings: Doc<"readings">[];
  switchesById: Map<Id<"switches">, Doc<"switches">>;
  clientsById: Map<Id<"clients">, Doc<"clients">>;
}> {
  const terms = search.split(/\s+/).filter(Boolean);
  const [switchCandidates, clientSearch] = await Promise.all([
    ctx.db.query("switches")
      .withSearchIndex("search_code", (q) => q.search("code", search).eq("tenantId", tenantId))
      .take(MAX_READING_DIRECTORY_ROWS + 1),
    (async () => {
      let matchingIds: Set<Id<"clients">> | undefined;
      const clientsById = new Map<Id<"clients">, Doc<"clients">>();
      for (const term of terms) {
        const [names, families] = await Promise.all([
          ctx.db.query("clients")
            .withSearchIndex("search_name", (q) => q.search("name", term).eq("tenantId", tenantId))
            .take(MAX_READING_DIRECTORY_ROWS + 1),
          ctx.db.query("clients")
            .withSearchIndex("search_family", (q) => q.search("family", term).eq("tenantId", tenantId))
            .take(MAX_READING_DIRECTORY_ROWS + 1),
        ]);
        if (names.length > MAX_READING_DIRECTORY_ROWS || families.length > MAX_READING_DIRECTORY_ROWS) {
          throw new Error("This readings search has too many client matches; refine the search");
        }
        const idsForTerm = new Set<Id<"clients">>();
        for (const client of [...names, ...families]) {
          if (client.tenantId !== tenantId) continue;
          idsForTerm.add(client._id);
          clientsById.set(client._id, client);
        }
        matchingIds = matchingIds
          ? new Set([...matchingIds].filter((id) => idsForTerm.has(id)))
          : idsForTerm;
        if (matchingIds.size === 0) break;
      }
      return { matchingIds: matchingIds ?? new Set<Id<"clients">>(), clientsById };
    })(),
  ]);
  if (switchCandidates.length > MAX_READING_DIRECTORY_ROWS) {
    throw new Error("This readings search has too many switch matches; refine the search");
  }

  const matchingSwitches = switchCandidates.filter(
    (networkSwitch) => networkSwitch.tenantId === tenantId &&
      networkSwitch.code.toLocaleLowerCase().includes(search),
  );
  const matchingClients = [...clientSearch.matchingIds]
    .map((id) => clientSearch.clientsById.get(id))
    .filter((client): client is Doc<"clients"> => client !== undefined)
    .filter((client) =>
      `${client.name} ${client.family ?? ""}`.trim().toLocaleLowerCase().includes(search)
    );
  const [switchReadings, clientReadings] = await Promise.all([
    Promise.all(matchingSwitches.map((networkSwitch) =>
      ctx.db.query("readings")
        .withIndex("by_switch_period", (q) =>
          q.eq("switchId", networkSwitch._id).eq("year", year).eq("month", month),
        )
        .first(),
    )),
    Promise.all(matchingClients.map(async (client) => {
      const rows = await ctx.db.query("readings")
        .withIndex("by_client_period", (q) =>
          q.eq("clientId", client._id).eq("year", year).eq("month", month),
        )
        .take(MAX_READING_DIRECTORY_ROWS + 1);
      if (rows.length > MAX_READING_DIRECTORY_ROWS) {
        throw new Error("This readings search has too many matching readings; refine the search");
      }
      return rows;
    })),
  ]);
  const rows = new Map<string, Doc<"readings">>();
  for (const reading of [...switchReadings, ...clientReadings.flat()]) {
    if (reading?.tenantId === tenantId) rows.set(String(reading._id), reading);
  }
  if (rows.size > MAX_READING_DIRECTORY_ROWS) {
    throw new Error("This readings search has too many matching readings; refine the search");
  }
  return {
    readings: [...rows.values()],
    switchesById: new Map(matchingSwitches.map((networkSwitch) => [networkSwitch._id, networkSwitch])),
    clientsById: new Map(matchingClients.map((client) => [client._id, client])),
  };
}

async function assertReadingAssociation(
  ctx: MutationCtx,
  reading: Doc<"readings">,
): Promise<Doc<"switches">> {
  const [networkSwitch, client] = await Promise.all([
    ctx.db.get(reading.switchId),
    ctx.db.get(reading.clientId),
  ]);
  if (
    !networkSwitch || networkSwitch.tenantId !== reading.tenantId ||
    !client || client.tenantId !== reading.tenantId
  ) {
    throw new Error("Reading switch/client tenant association is inconsistent");
  }
  return networkSwitch;
}

async function auditReadingWrite(
  ctx: MutationCtx,
  input: {
    tenantId: Id<"tenants">;
    readingId: Id<"readings">;
    clientId: Id<"clients">;
    actorId: Id<"users">;
    switchCode: string;
    year: number;
    month: number;
    currValue: number;
    kwh: number;
    created: boolean;
  },
): Promise<void> {
  await audit(ctx, {
    tenantId: input.tenantId,
    type: input.created ? "reading.recorded" : "reading.corrected",
    entity: "readings",
    entityId: input.readingId,
    actorId: input.actorId,
    clientId: input.clientId,
    summary: `Manual meter reading ${input.created ? "recorded" : "corrected"} for ${input.switchCode}, ${input.month}/${input.year}: ${input.currValue} (${input.kwh} kWh)`,
  });
}

async function loadReadingChain(ctx: MutationCtx, switchId: Id<"switches">) {
  const rows = await ctx.db.query("readings")
    .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
    .take(MAX_READING_CHAIN_ROWS + 1);
  if (rows.length > MAX_READING_CHAIN_ROWS) {
    throw new Error("This switch reading chain exceeds the safe one-operation recalculation limit");
  }
  return rows;
}

function prepareReadingChain(all: Doc<"readings">[], input: ReadingWriteInput) {
  const existing = all.find((row) => row.year === input.year && row.month === input.month);
  if (existing && !input.allowUpdate) {
    throw new Error(`A reading already exists for ${input.month}/${input.year} on this switch`);
  }

  const temporaryId = "__pending_reading__";
  const chain = calculateReadingChain([
    ...all.map((row) => ({
      id: row._id,
      year: row.year,
      month: row.month,
      currValue: row.year === input.year && row.month === input.month
        ? input.currValue
        : row.currValue,
    })).filter((row) => !existing || row.id !== existing._id),
    ...(existing
      ? [{ id: existing._id, year: input.year, month: input.month, currValue: input.currValue }]
      : [{ id: temporaryId, year: input.year, month: input.month, currValue: input.currValue }]),
  ]);
  const target = chain.find((row) => row.year === input.year && row.month === input.month);
  if (!target) throw new Error("Could not calculate reading period");
  return { all, existing, temporaryId, chain, target };
}

async function persistReadingChain(
  ctx: MutationCtx,
  input: ReadingWriteInput,
  plan: ReturnType<typeof prepareReadingChain>,
): Promise<{ id: Id<"readings">; created: boolean; kwh: number }> {
  const { all, existing, temporaryId, chain, target } = plan;
  let id: Id<"readings">;
  const created = !existing;
  if (existing) {
    id = existing._id;
  } else {
    id = await ctx.db.insert("readings", {
      tenantId: input.tenantId,
      switchId: input.switchId,
      clientId: input.clientId,
      year: input.year,
      month: input.month,
      prevValue: target.prevValue,
      currValue: input.currValue,
      kwh: target.kwh,
      recordedBy: input.recordedBy,
      createdAt: Date.now(),
      via: input.via,
      uploadId: input.uploadId,
    });
  }

  const byId = new Map(all.map((row) => [String(row._id), row]));
  for (const row of chain) {
    if (row.id === temporaryId || row.id === id) continue;
    const previous = byId.get(String(row.id));
    if (previous && (previous.prevValue !== row.prevValue || previous.kwh !== row.kwh)) {
      await ctx.db.patch(previous._id, { prevValue: row.prevValue, kwh: row.kwh });
    }
  }
  if (existing) {
    await ctx.db.patch(id, {
      currValue: input.currValue,
      prevValue: target.prevValue,
      kwh: target.kwh,
      via: input.via ?? "manual",
    });
  }
  return { id, created, kwh: target.kwh };
}

/** Persist a reading and recalculate later deltas in the same transaction. */
export async function writeReadingWithChain(
  ctx: MutationCtx,
  input: ReadingWriteInput,
): Promise<{ id: Id<"readings">; created: boolean; kwh: number }> {
  const all = input.existingRows ?? await loadReadingChain(ctx, input.switchId);
  return await persistReadingChain(ctx, input, prepareReadingChain(all, input));
}

/** Rebase all retained periods after a reading is removed. */
export async function recalculateSwitchReadingChain(
  ctx: MutationCtx,
  switchId: Id<"switches">,
): Promise<void> {
  const rows = await loadReadingChain(ctx, switchId);
  const chain = calculateReadingChain(rows.map((row) => ({
    id: row._id,
    year: row.year,
    month: row.month,
    currValue: row.currValue,
  })));
  for (const row of chain) {
    const previous = rows.find((item) => item._id === row.id);
    if (previous && (previous.prevValue !== row.prevValue || previous.kwh !== row.kwh)) {
      await ctx.db.patch(previous._id, { prevValue: row.prevValue, kwh: row.kwh });
    }
  }
}

export const listByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    canViewReadings(user);
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_tenant_period", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .order("desc")
      .take(LEGACY_PERIOD_LIST_LIMIT + 1);
    if (readings.length > LEGACY_PERIOD_LIST_LIMIT) {
      throw new Error("This legacy reading period exceeds its safe 250-row limit; use the paginated endpoint");
    }
    return readings;
  },
});

/** Bounded, tenant-scoped period list for the staff Readings screen. */
export const listByPeriodPage = query({
  args: {
    year: v.number(),
    month: v.number(),
    paginationOpts: paginationOptsValidator,
    search: v.optional(v.string()),
    sortBy: v.optional(v.union(
      v.literal("switch"),
      v.literal("client"),
      v.literal("prev"),
      v.literal("curr"),
      v.literal("kwh"),
      v.literal("via"),
    )),
    sortDirection: v.optional(v.union(v.literal("asc"), v.literal("desc"))),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewReadings(user);
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }

    const pageSize = Math.max(1, Math.min(args.paginationOpts.numItems, 100));
    const search = args.search?.trim().toLocaleLowerCase();
    const sortBy = args.sortBy;
    const sortDirection = args.sortDirection ?? (sortBy ? "asc" : "desc");
    const needsCustomOrder = Boolean(search || sortBy);
    if (needsCustomOrder) {
      let candidates: Doc<"readings">[];
      let switchesById = new Map<Id<"switches">, Doc<"switches">>();
      let clientsById = new Map<Id<"clients">, Doc<"clients">>();
      if (search) {
        const result = await readingsMatchingSearch(ctx, tenantId, args.year, args.month, search);
        candidates = result.readings;
        switchesById = result.switchesById;
        clientsById = result.clientsById;
      } else {
        candidates = await ctx.db.query("readings")
          .withIndex("by_tenant_period", (q) =>
            q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
          )
          .take(MAX_READING_DIRECTORY_ROWS + 1);
      }
      if (!search && candidates.length > MAX_READING_DIRECTORY_ROWS) {
        throw new Error("This readings search or sort exceeds its safe 1,000-row limit; refine the search or use the default order");
      }
      const switchIds = new Set(candidates.map((reading) => reading.switchId));
      const clientIds = new Set(candidates.map((reading) => reading.clientId));
      await Promise.all([
        ...[...switchIds].filter((id) => !switchesById.has(id)).map(async (id) => {
          const networkSwitch = await ctx.db.get(id);
          if (networkSwitch) switchesById.set(id, networkSwitch);
        }),
        ...[...clientIds].filter((id) => !clientsById.has(id)).map(async (id) => {
          const client = await ctx.db.get(id);
          if (client) clientsById.set(id, client);
        }),
      ]);
      const rows = candidates.map((reading) => {
        const networkSwitch = switchesById.get(reading.switchId);
        const client = clientsById.get(reading.clientId);
        const validSwitch = networkSwitch?.tenantId === tenantId && networkSwitch.clientId === reading.clientId
          ? networkSwitch
          : null;
        const validClient = client?.tenantId === tenantId ? client : null;
        return {
          ...reading,
          switchCode: validSwitch?.code ?? reading.switchId,
          clientName: validClient ? `${validClient.name} ${validClient.family ?? ""}`.trim() : reading.clientId,
        };
      });
      const matchingRows = search
        ? rows.filter((row) => `${row.switchCode} ${row.clientName}`.toLocaleLowerCase().includes(search))
        : rows;
      const valueFor = (row: (typeof rows)[number]) => {
        switch (sortBy) {
          case "switch": return row.switchCode;
          case "client": return row.clientName;
          case "prev": return row.prevValue;
          case "curr": return row.currValue;
          case "kwh": return row.kwh;
          case "via": return row.via ?? "manual";
          default: return row._creationTime;
        }
      };
      matchingRows.sort((left, right) => {
        const a = valueFor(left);
        const b = valueFor(right);
        const compared = typeof a === "number" && typeof b === "number"
          ? a - b
          : String(a).localeCompare(String(b), undefined, { numeric: true });
        const directed = sortDirection === "desc" ? -compared : compared;
        return directed || String(left._id).localeCompare(String(right._id));
      });
      const cursor = args.paginationOpts.cursor;
      const offset = cursor === null ? 0 : Number(cursor);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > matchingRows.length) {
        throw new Error("Invalid readings cursor");
      }
      const page = matchingRows.slice(offset, offset + pageSize);
      const nextOffset = offset + page.length;
      return {
        page,
        isDone: nextOffset >= matchingRows.length,
        continueCursor: String(nextOffset),
      };
    }

    const result = await ctx.db.query("readings")
      .withIndex("by_tenant_period", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: pageSize,
      });

    const page = await Promise.all(result.page.map(async (reading) => {
      const [networkSwitch, client] = await Promise.all([
        ctx.db.get(reading.switchId),
        ctx.db.get(reading.clientId),
      ]);
      const validSwitch = networkSwitch?.tenantId === tenantId && networkSwitch.clientId === reading.clientId
        ? networkSwitch
        : null;
      const validClient = client?.tenantId === tenantId ? client : null;
      return {
        ...reading,
        switchCode: validSwitch?.code ?? reading.switchId,
        clientName: validClient ? `${validClient.name} ${validClient.family ?? ""}`.trim() : reading.clientId,
      };
    }));
    return { ...result, page };
  },
});

/** Exact tenant-scoped total for the selected period, with a bounded rollout fallback. */
export const directoryCountByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) return null;
    canViewReadings(user);
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }
    if (await readingPeriodCountsReady(ctx)) {
      return { totalRecordCount: await countTenantReadingPeriod(ctx, tenantId, args.year, args.month) };
    }
    const rows = await ctx.db.query("readings")
      .withIndex("by_tenant_period", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .take(5_001);
    return rows.length <= 5_000 ? { totalRecordCount: rows.length } : null;
  },
});

/** Small indexed code-prefix lookup for the manual reading form. */
export const searchActiveConsumptionSwitches = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) return [];
    canViewReadings(user);
    const prefix = args.q.trim().toUpperCase();
    if (prefix.length < 2 || prefix.length > 40) return [];
    const candidates = await ctx.db.query("switches")
      .withIndex("by_tenant_billing_status_code", (q) =>
        q.eq("tenantId", tenantId).eq("billingMode", "consumption").eq("status", "active")
          .gte("code", prefix).lt("code", `${prefix}${String.fromCharCode(0xffff)}`),
      )
      .take(20);
    const matches = candidates;
    return await Promise.all(matches.map(async (networkSwitch) => {
      const client = await ctx.db.get(networkSwitch.clientId);
      return {
        _id: networkSwitch._id,
        code: networkSwitch.code,
        clientName: client?.tenantId === tenantId
          ? `${client.name} ${client.family ?? ""}`.trim()
          : "—",
      };
    }));
  },
});

/** Reading history for one switch (details popup). */
export const forSwitch = query({
  args: { switchId: v.string() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    canViewReadings(user);
    const switchId = ctx.db.normalizeId("switches", args.switchId);
    if (!switchId) return [];
    const sw = await ctx.db.get(switchId);
    if (!sw || sw.tenantId !== tenantId) return [];
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
      .order("desc")
      .take(251);
    if (readings.length > 250) {
      throw new Error("Switch reading history exceeds the safe one-shot limit; use the paginated endpoint");
    }
    return readings.filter((reading) => reading.tenantId === tenantId);
  },
});

/** Cursor-paginated switch history for the staff details dialog. */
export const forSwitchPage = query({
  args: {
    switchId: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewReadings(user);
    const switchId = ctx.db.normalizeId("switches", args.switchId);
    if (!switchId) return { page: [], isDone: true, continueCursor: "" };
    const networkSwitch = await ctx.db.get(switchId);
    if (!networkSwitch || networkSwitch.tenantId !== tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db.query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", switchId))
      .order("desc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 50)),
      });
    return {
      ...result,
      page: result.page.filter((reading) => reading.tenantId === tenantId),
    };
  },
});

export const listByClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && (client.userId !== user._id || client.tenantId !== tenantId)) return [];
    if (user.role !== ROLES.CUSTOMER) {
      canManageClients(user);
      if (client.tenantId !== tenantId) return [];
    }
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_client", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .take(8_001);
    if (readings.length > 8_000) {
      throw new Error("Reading history exceeds the safe one-shot limit; use the recent summary endpoint");
    }
    return readings.filter((reading) => reading.tenantId === tenantId);
  },
});

/** Exact recent consumption for the customer dashboard, bounded to its six latest periods. */
export const recentConsumption = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER || !tenantId) {
      return { status: "unavailable" as const, periods: [] };
    }
    const client = await ctx.db.get(args.clientId);
    if (!client || client.tenantId !== tenantId || client.userId !== user._id) {
      return { status: "unavailable" as const, periods: [] };
    }

    // Read the six newest billing periods. The extra row lets us prove that
    // the oldest included period ended before the cap. If not, fail closed.
    const candidates = await ctx.db.query("readings")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .take(MAX_RECENT_READING_ROWS + 1);
    return summarizeRecentReadings(candidates, tenantId, client._id);
  },
});

export const record = mutation({
  args: {
    switchId: v.id("switches"),
    year: v.number(),
    month: v.number(),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }

    const sw = await ctx.db.get(args.switchId);
    if (!sw || sw.tenantId !== tenantId) throw new Error("Switch not found in your tenant");
    if (sw.status !== "active") throw new Error("Switch is not active");
    if (sw.billingMode !== "consumption") throw new Error("Fixed-billing switches do not accept meter readings");
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    const saved = await writeReadingWithChain(ctx, {
      tenantId,
      switchId: args.switchId,
      clientId: sw.clientId,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      recordedBy: user._id,
    });
    await auditReadingWrite(ctx, {
      tenantId,
      readingId: saved.id,
      clientId: sw.clientId,
      actorId: user._id,
      switchCode: sw.code,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      kwh: saved.kwh,
      created: saved.created,
    });
    return saved.id;
  },
});

/** Internal: insert the initial reading for a newly seeded consumption switch. */
export const recordInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    switchId: v.id("switches"),
    clientId: v.id("clients"),
    year: v.number(),
    month: v.number(),
    prevValue: v.number(),
    currValue: v.number(),
    recordedBy: v.id("users"),
  },
  handler: async (ctx, args) => {
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }
    if (!Number.isSafeInteger(args.prevValue) || args.prevValue < 0 ||
      !Number.isSafeInteger(args.currValue) || args.currValue < args.prevValue ||
      !Number.isSafeInteger(args.currValue - args.prevValue)) {
      throw new Error("Reading values must be safe non-negative integers in chronological order");
    }

    const [tenant, client, networkSwitch, recorder] = await Promise.all([
      ctx.db.get(args.tenantId),
      ctx.db.get(args.clientId),
      ctx.db.get(args.switchId),
      ctx.db.get(args.recordedBy),
    ]);
    if (!tenant || !client || client.tenantId !== args.tenantId ||
      !networkSwitch || networkSwitch.tenantId !== args.tenantId ||
      networkSwitch.clientId !== args.clientId ||
      networkSwitch.billingMode !== "consumption" || networkSwitch.status !== "active") {
      throw new Error("Reading switch/client relationship is inconsistent");
    }
    if (!recorder || recorder.tenantId !== args.tenantId) {
      // Internal seed records still need a valid same-tenant actor. Do not
      // let an internal caller fabricate attribution or use a customer account.
      throw new Error("Reading recorder is not authorized for this tenant");
    }
    canRecordReadings(recorder);
    const existing = await ctx.db.query("readings")
      .withIndex("by_switch_period", (q) =>
        q.eq("switchId", args.switchId).eq("year", args.year).eq("month", args.month),
      )
      .first();
    if (existing) throw new Error("A reading already exists for this switch period");

    return await ctx.db.insert("readings", {
      tenantId: args.tenantId,
      switchId: args.switchId,
      clientId: args.clientId,
      year: args.year,
      month: args.month,
      prevValue: args.prevValue,
      currValue: args.currValue,
      kwh: args.currValue - args.prevValue,
      recordedBy: args.recordedBy,
      createdAt: Date.now(),
    });
  },
});

/** Edit a reading: recompute kWh from the previous period's value. */
export const update = mutation({
  args: {
    id: v.id("readings"),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const reading = await ctx.db.get(args.id);
    if (!reading) throw new Error("Reading not found");
    await requireStaff(ctx, reading.tenantId);
    const networkSwitch = await assertReadingAssociation(ctx, reading);
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    const saved = await writeReadingWithChain(ctx, {
      tenantId: reading.tenantId,
      switchId: reading.switchId,
      clientId: reading.clientId,
      year: reading.year,
      month: reading.month,
      currValue: args.currValue,
      recordedBy: reading.recordedBy,
      via: "manual",
      allowUpdate: true,
    });
    await auditReadingWrite(ctx, {
      tenantId: reading.tenantId,
      readingId: reading._id,
      clientId: reading.clientId,
      actorId: user._id,
      switchCode: networkSwitch.code,
      year: reading.year,
      month: reading.month,
      currValue: args.currValue,
      kwh: saved.kwh,
      created: false,
    });
  },
});

// ── Monthly worksheet (Excel-style reading entry) ───────────────────────────

/**
 * One row of the monthly reading worksheet: every ACTIVE consumption switch
 * (fixed-billing switches don't need meter readings), with identity/context
 * columns and the reading state for the requested period.
 */
export const worksheet = query({
  args: {
    year: v.number(),
    month: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    canViewReadings(user);
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid worksheet period");
    }

    const page = await ctx.db.query("switches")
      .withIndex("by_tenant_billing_mode_code", (q) =>
        q.eq("tenantId", tenantId).eq("billingMode", "consumption"),
      )
      .order("asc")
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(1, Math.min(args.paginationOpts.numItems, 25)),
      });
    const switches = page.page;
    const joined = await Promise.all(switches.map(async (networkSwitch) => {
      const [client, cabinet, currentRows, priorSameYear, priorYear] = await Promise.all([
        ctx.db.get(networkSwitch.clientId),
        ctx.db.get(networkSwitch.cabinetId),
        ctx.db.query("readings").withIndex("by_switch_period", (q) =>
          q.eq("switchId", networkSwitch._id).eq("year", args.year).eq("month", args.month),
        ).take(2),
        ctx.db.query("readings").withIndex("by_switch_period", (q) =>
          q.eq("switchId", networkSwitch._id).eq("year", args.year).lt("month", args.month),
        ).order("desc").first(),
        ctx.db.query("readings").withIndex("by_switch_period", (q) =>
          q.eq("switchId", networkSwitch._id).lt("year", args.year),
        ).order("desc").first(),
      ]);
      if (currentRows.length > 1) {
        throw new Error(`Duplicate reading period for switch ${networkSwitch.code}; review required`);
      }
      const readingMatches = (reading: typeof priorSameYear) => Boolean(
        reading && reading.tenantId === tenantId &&
        reading.switchId === networkSwitch._id && reading.clientId === networkSwitch.clientId,
      );
      const current = currentRows[0] && readingMatches(currentRows[0]) ? currentRows[0] : null;
      const sameYear = readingMatches(priorSameYear) ? priorSameYear : null;
      const earlierYear = readingMatches(priorYear) ? priorYear : null;
      const prior = sameYear ?? earlierYear;
      const safeClient = client?.tenantId === tenantId ? client : null;
      const safeCabinet = cabinet?.tenantId === tenantId ? cabinet : null;
      return {
        networkSwitch,
        client: safeClient,
        zone: safeCabinet?.zone ?? "",
        current,
        prior,
      };
    }));

    const zones = [...new Set(joined.map((item) => item.zone).filter(Boolean))];
    const assignmentRowsByZone = new Map<string, Doc<"zoneStaffAssignments">[]>();
    for (const zone of zones) {
      const assignments = await ctx.db.query("zoneStaffAssignments")
        .withIndex("by_tenant_zone", (q) => q.eq("tenantId", tenantId).eq("zone", zone))
        .take(101);
      if (assignments.length > 100) {
        throw new Error(`Too many staff assignments in zone ${zone} for a safe worksheet page`);
      }
      assignmentRowsByZone.set(zone, assignments.filter((row) => row.tenantId === tenantId && row.kind === "collector"));
    }
    const collectorIds = [...new Set([...assignmentRowsByZone.values()].flat().map((row) => row.userId))];
    const collectorRows = await Promise.all(collectorIds.map((id) => ctx.db.get(id)));
    const collectorNames = new Map(collectorIds.map((id, index) => {
      const collector = collectorRows[index];
      return [id, collector?.tenantId === tenantId ? collector.name ?? collector.phone ?? "—" : "—"] as const;
    }));

    return {
      ...page,
      page: joined.map(({ networkSwitch, client, zone, current, prior }) => ({
        switchId: networkSwitch._id,
        switchCode: networkSwitch.code,
        switchType: networkSwitch.type,
        status: networkSwitch.status,
        clientId: networkSwitch.clientId,
        clientName: client ? `${client.name} ${client.family ?? ""}`.trim() : "—",
        clientCode: client?.code ?? "",
        zone,
        collectors: (assignmentRowsByZone.get(zone) ?? [])
          .map((assignment) => collectorNames.get(assignment.userId) ?? "—")
          .sort(),
        cabinetId: networkSwitch.cabinetId,
        prevValue: prior?.currValue ?? 0,
        hasPrior: prior !== null,
        currValue: current?.currValue ?? null,
        kwh: current?.kwh ?? null,
        via: current?.via ?? null,
      })),
    };
  },
});

/**
 * Upsert one worksheet cell: creates the month's reading or edits it.
 * Only consumption switches; currValue must be ≥ previous reading.
 */
export const setReading = mutation({
  args: {
    switchId: v.id("switches"),
    year: v.number(),
    month: v.number(),
    currValue: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (!Number.isSafeInteger(args.currValue) || args.currValue < 0) {
      throw new Error("Reading must be a non-negative whole number");
    }
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }

    const sw = await ctx.db.get(args.switchId);
    if (!sw || sw.tenantId !== tenantId) throw new Error("Switch not found in your tenant");
    if (sw.status !== "active") throw new Error(`Switch ${sw.code} is not active`);
    if (sw.billingMode !== "consumption") {
      throw new Error(`Switch ${sw.code} is fixed-billing — no meter reading needed`);
    }

    const saved = await writeReadingWithChain(ctx, {
      tenantId,
      switchId: args.switchId,
      clientId: sw.clientId,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      recordedBy: user._id,
      via: "manual",
      allowUpdate: true,
    });
    await auditReadingWrite(ctx, {
      tenantId,
      readingId: saved.id,
      clientId: sw.clientId,
      actorId: user._id,
      switchCode: sw.code,
      year: args.year,
      month: args.month,
      currValue: args.currValue,
      kwh: saved.kwh,
      created: saved.created,
    });
    return saved;
  },
});

/**
 * Batch upsert from the Excel-import flow. Rows that fail validation are
 * reported per-row; valid rows are still saved (partial success), so the
 * user can fix exactly the flagged cells and re-import.
 */
export const importReadings = mutation({
  args: {
    year: v.number(),
    month: v.number(),
    rows: v.array(
      v.object({
        switchCode: v.string(),
        currValue: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (!Number.isInteger(args.year) || args.year < 1900 || args.year > 9999 ||
      !Number.isInteger(args.month) || args.month < 1 || args.month > 12) {
      throw new Error("Invalid reading period");
    }
    if (args.rows.length > 2000) throw new Error("Import limited to 2000 rows per batch");

    const duplicateCodes = new Set<string>();
    const codeCounts = new Map<string, number>();
    for (const row of args.rows) {
      const code = row.switchCode.trim().toUpperCase();
      codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
    }
    for (const [code, count] of codeCounts) {
      if (count > 1) duplicateCodes.add(code);
    }

    // Resolve only codes present in this bounded import. Collecting the tenant's
    // full switch directory made a small spreadsheet import proportional to
    // every switch the tenant had ever created.
    const requestedCodes = [...new Set(args.rows.map((row) => row.switchCode.trim().toUpperCase()))]
      .filter((code) => code.length > 0);
    const switchMatches = await Promise.all(requestedCodes.map(async (code) => {
      const matches = await ctx.db
        .query("switches")
        .withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId).eq("code", code))
        .take(2);
      return [code, matches] as const;
    }));
    const switchesByCode = new Map(switchMatches);

    const results: {
      switchCode: string;
      ok: boolean;
      error?: string;
      kwh?: number;
    }[] = [];
    let chainRowsRead = 0;
    let reservedWrites = 0;
    let chainReadLimitReached = false;
    for (const row of args.rows) {
      const code = row.switchCode.trim().toUpperCase();
      if (duplicateCodes.has(code)) {
        results.push({ switchCode: code, ok: false, error: "Duplicate switch in this import batch" });
        continue;
      }
      const matches = switchesByCode.get(code) ?? [];
      if (matches.length > 1) {
        results.push({ switchCode: code, ok: false, error: "Duplicate switch code in tenant; contact an administrator" });
        continue;
      }
      const sw = matches[0];
      if (!sw) {
        results.push({ switchCode: code, ok: false, error: "Unknown switch code" });
        continue;
      }
      if (sw.billingMode !== "consumption") {
        results.push({ switchCode: code, ok: false, error: "Fixed-billing switch" });
        continue;
      }
      if (sw.status !== "active") {
        results.push({ switchCode: code, ok: false, error: "Switch not active" });
        continue;
      }
      if (!Number.isSafeInteger(row.currValue) || row.currValue < 0) {
        results.push({ switchCode: code, ok: false, error: "Value must be a non-negative whole number" });
        continue;
      }

      if (chainReadLimitReached) {
        results.push({ switchCode: code, ok: false, error: "Import exceeded the safe aggregate history-read budget; split into smaller batches" });
        continue;
      }

      let chainRows: Doc<"readings">[];
      try {
        chainRows = await loadReadingChain(ctx, sw._id);
      } catch (error) {
        results.push({
          switchCode: code,
          ok: false,
          error: error instanceof Error ? error.message : "Invalid reading sequence",
        });
        continue;
      }
      chainRowsRead += chainRows.length;
      if (chainRowsRead > MAX_IMPORT_CHAIN_READ_ROWS) {
        chainReadLimitReached = true;
        results.push({ switchCode: code, ok: false, error: "Import exceeded the safe aggregate history-read budget; split into smaller batches" });
        continue;
      }

      const input: ReadingWriteInput = {
        tenantId,
        switchId: sw._id,
        clientId: sw.clientId,
        year: args.year,
        month: args.month,
        currValue: row.currValue,
        recordedBy: user._id,
        via: "manual",
        allowUpdate: true,
        existingRows: chainRows,
      };
      let plan: ReturnType<typeof prepareReadingChain>;
      try {
        // Keep expected meter-chain validation failures row-local, but do all
        // validation before the first write for this row. Database write
        // failures below are deliberately not caught so Convex rolls back the
        // complete mutation instead of committing a partial chain.
        plan = prepareReadingChain(chainRows, input);
      } catch (error) {
        results.push({
          switchCode: code,
          ok: false,
          error: error instanceof Error ? error.message : "Invalid reading sequence",
        });
        continue;
      }

      // Existing chain writes (or insertion) plus one event per successful
      // imported reading. Reserve for both before any row writes.
      const writeUpperBound = chainRows.length + 2;
      if (reservedWrites + writeUpperBound > MAX_IMPORT_WRITE_BUDGET) {
        results.push({ switchCode: code, ok: false, error: "Import exceeded the safe transaction write budget; split into smaller batches" });
        continue;
      }
      reservedWrites += writeUpperBound;
      const saved = await persistReadingChain(ctx, input, plan);
      await auditReadingWrite(ctx, {
        tenantId,
        readingId: saved.id,
        clientId: sw.clientId,
        actorId: user._id,
        switchCode: sw.code,
        year: args.year,
        month: args.month,
        currValue: row.currValue,
        kwh: saved.kwh,
        created: saved.created,
      });
      results.push({ switchCode: code, ok: true, kwh: saved.kwh });
    }
    return results;
  },
});

export const remove = mutation({
  args: { id: v.id("readings") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canRecordReadings(user);
    const reading = await ctx.db.get(args.id);
    if (!reading) return;
    await requireStaff(ctx, reading.tenantId);
    const networkSwitch = await assertReadingAssociation(ctx, reading);
    await ctx.db.delete(args.id);
    await recalculateSwitchReadingChain(ctx, reading.switchId);
    await audit(ctx, {
      tenantId: reading.tenantId,
      type: "reading.deleted",
      entity: "readings",
      entityId: reading._id,
      actorId: user._id,
      clientId: reading.clientId,
      summary: `Meter reading removed for ${networkSwitch.code}, ${reading.month}/${reading.year}: ${reading.currValue} (${reading.kwh} kWh)`,
    });
  },
});
