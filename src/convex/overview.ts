import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireTenantId } from "./roles";
import { ROLES } from "./schema";
import {
  countTenantCabinetStatuses,
  countTenantClientStatuses,
} from "./overviewAggregates";
import { overviewRollupsReady } from "./overviewRollups";

const statusPageValidator = v.object({
  page: v.array(v.object({ status: v.string() })),
  isDone: v.boolean(),
  continueCursor: v.string(),
});
const MAX_STATUS_PAGE_SIZE = 250;

function boundedStatusPagination(opts: {
  numItems: number;
  cursor: string | null;
  endCursor?: string | null;
  id?: number;
  maximumBytesRead?: number;
  maximumRowsRead?: number;
}) {
  return {
    ...opts,
    numItems: Math.min(Math.max(1, opts.numItems), MAX_STATUS_PAGE_SIZE),
  };
}

/** Exact bounded dashboard counts; intentionally fails closed beyond the scan ceiling. */
export const summary = query({
  args: {},
  returns: v.union(
    v.object({
      available: v.literal(true),
      clientCount: v.number(),
      activeClients: v.number(),
      cabinetCount: v.number(),
      attentionCabinets: v.number(),
      offlineCabinetCount: v.number(),
      maintenanceCabinetCount: v.number(),
    }),
    v.object({
      available: v.literal(false),
      reason: v.literal("rollup_required"),
    }),
  ),
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return {
        available: true as const,
        clientCount: 0,
        activeClients: 0,
        cabinetCount: 0,
        attentionCabinets: 0,
        offlineCabinetCount: 0,
        maintenanceCabinetCount: 0,
      };
    }
    if (await overviewRollupsReady(ctx)) {
      const [activeClients, suspendedClients, archivedClients] =
        await countTenantClientStatuses(ctx, tenantId);
      const [operationalCabinets, maintenanceCabinets, offlineCabinets] =
        await countTenantCabinetStatuses(ctx, tenantId);
      return {
        available: true as const,
        clientCount: activeClients + suspendedClients + archivedClients,
        activeClients,
        cabinetCount:
          operationalCabinets + maintenanceCabinets + offlineCabinets,
        attentionCabinets: maintenanceCabinets + offlineCabinets,
        offlineCabinetCount: offlineCabinets,
        maintenanceCabinetCount: maintenanceCabinets,
      };
    }
    const limit = 1_000;
    const [clients, cabinets] = await Promise.all([
      ctx.db
        .query("clients")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(limit + 1),
      ctx.db
        .query("cabinets")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(limit + 1),
    ]);
    if (clients.length > limit || cabinets.length > limit) {
      return { available: false as const, reason: "rollup_required" as const };
    }
    return {
      available: true as const,
      clientCount: clients.length,
      activeClients: clients.filter((client) => client.status === "active")
        .length,
      cabinetCount: cabinets.length,
      attentionCabinets: cabinets.filter(
        (cabinet) => cabinet.status !== "operational",
      ).length,
      offlineCabinetCount: cabinets.filter(
        (cabinet) => cabinet.status === "offline",
      ).length,
      maintenanceCabinetCount: cabinets.filter(
        (cabinet) => cabinet.status === "maintenance",
      ).length,
    };
  },
});

/**
 * Minimal, paginated fields for the staff Overview counters. Returning only
 * statuses avoids exposing client or cabinet details to this dashboard query.
 */
export const clientStatuses = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: statusPageValidator,
  handler: async (ctx, { paginationOpts }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .paginate(boundedStatusPagination(paginationOpts));
    return {
      page: result.page.map(({ status }) => ({ status })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

export const cabinetStatuses = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: statusPageValidator,
  handler: async (ctx, { paginationOpts }) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { page: [], isDone: true, continueCursor: "" };
    }
    const result = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .paginate(boundedStatusPagination(paginationOpts));
    return {
      page: result.page.map(({ status }) => ({ status })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});
