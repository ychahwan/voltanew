import { internetPlanForMonth } from "../lib/internet-plan";
import { v } from "convex/values";
import {
  paginationOptsValidator,
  paginationResultValidator,
} from "convex/server";
import {
  query,
  mutation,
  internalMutation,
  internalAction,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  mutation as aggregateMutation,
  internalMutation as aggregateInternalMutation,
} from "./overviewAggregates";
import {
  queryTenantBillPeriodDirectory,
  queryTenantBillPeriodTotals,
  countTenantCollectableBillRecords,
  queryTenantExpenseCategorySums,
  queryTenantOverdueRollup,
  queryTenantPeriodAnalytics,
  queryClientBalanceRollup,
} from "./financialAggregates";
import {
  billPeriodDirectoryRollupReady,
  expenseAnalyticsRollupReady,
  overdueRollupReady,
  periodAnalyticsRollupReady,
  clientBalanceRollupReady,
} from "./overviewRollups";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { computeBillLines, aggregatePaymentsByBill } from "../lib/bill-math";
import { buildBillDraftLines } from "../lib/bill-draft";
import { summarizeOverdueAgeing } from "../lib/bill-status";
import { allocateBillNumber } from "./billNumbers";
import { linkedClientForCustomer } from "./clientAccess";
import { resolveTenantClientSearch } from "./clientDirectorySearch";
import {
  reconcileOverridePayments,
  OFFICE_ADJUSTMENT_NOTE,
  OFFICE_SETTLEMENT_NOTE,
} from "./overrideReconcile";
import { isWaived } from "../lib/waivers";
import {
  requireTenantId,
  requireUser,
  requireStaff,
  isStaffRole,
  canManageSettings,
  canManageExpenses,
  canManageClients,
  canApprovePayments,
  canCollect,
} from "./roles";
import { BILL_STATUSES, ROLES, currencyValidator } from "./schema";
import { writeEvent } from "./events";
import {
  MAX_BALANCE_HISTORY_DOCUMENTS,
  recalculateClientBalance,
  recalculateClientBalanceWithBudget,
  type BalanceHistoryReadBudget,
} from "./clientBalance";
import { LIMITS } from "../lib/limits";
import { normalizeReceiptPaperSize } from "../lib/receipt-layout";
import {
  collectorCanAccessClient,
  collectorAssignedZones,
  firstClientCollectionZone,
  MAX_COLLECTOR_TOPOLOGY_ROWS,
} from "./collectionScope";

// ── Queries ──────────────────────────────────────────────────────────────────

function requireBillingPeriod(year: number, month: number): void {
  if (
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 9999 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new Error("Invalid billing period");
  }
}

function assertBillPaymentLinks(
  bill: Doc<"bills">,
  payments: readonly Doc<"payments">[],
): void {
  if (
    !Number.isSafeInteger(bill.total) ||
    bill.total < 0 ||
    payments.some(
      (payment) =>
        payment.tenantId !== bill.tenantId ||
        payment.clientId !== bill.clientId ||
        payment.currency !== bill.currency ||
        !Number.isSafeInteger(payment.amount) ||
        payment.amount <= 0,
    )
  ) {
    throw new Error(
      "Bill/payment relationship or financial amount is inconsistent",
    );
  }
}

type EnrichedBillListRow = Doc<"bills"> & {
  clientInfo: Pick<
    Doc<"clients">,
    | "name"
    | "family"
    | "phone"
    | "code"
    | "address"
    | "building"
    | "street"
    | "status"
  > | null;
  paymentSummaryAvailable: boolean;
  paidAmount?: number;
  pendingAmount?: number;
  dueAmount?: number;
};

async function requireActiveBillClient(
  ctx: MutationCtx,
  bill: Doc<"bills">,
): Promise<Doc<"clients">> {
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Bill/client relationship is inconsistent");
  }
  if (client.status === "archived") {
    throw new Error("Bills for archived clients cannot be changed");
  }
  return client;
}

export const MAX_COLLECTOR_BILLS_PER_STATUS = 1_000;
export const MAX_COLLECTOR_PAGE_PAYMENT_ROWS = 3_500;
export const MAX_BILL_GENERATION_CLIENT_PAGE = 10;
const CLIENT_BILL_HISTORY_PAGE_SIZE = 25;
const CLIENT_BILL_PAGE_PAYMENT_BUDGET = 3_500;
const MAX_BILL_OVERRIDE_PAYMENT_ROWS = 1_000;
// The no-status worklist applies a non-void filter after the period index.
// Bound rows scanned independently from returned items so void-heavy periods
// cannot consume an unbounded read budget while filling a single page.
const MAX_BILLS_PAGE_ROWS_READ = 500;
const MAX_BILLS_PAGE_BYTES_READ = 2 * 1024 * 1024;
// Keep per-bill payment-index reads concurrent without allowing an oversized
// chart query to fan out across hundreds of database reads at once.
const ANALYTICS_PAYMENT_READ_BATCH_SIZE = 4;

export const list = query({
  args: {
    year: v.number(),
    month: v.number(),
    paginationOpts: paginationOptsValidator,
    status: v.optional(
      v.union(
        v.literal("open"),
        v.literal("partial"),
        v.literal("paid"),
        v.literal("void"),
      ),
    ),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    let collectorZones: string[] | null = null;
    if (user.role === ROLES.COLLECTOR && tenantId) {
      const scope = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!scope.available)
        throw new Error("Collector zone assignments exceed the safe limit");
      if (scope.zones.length > 0) collectorZones = scope.zones;
    }
    const clientsById = new Map<Id<"clients">, Doc<"clients">>();
    const zoneByClient = new Map<Id<"clients">, string | undefined>();
    const clientZone = async (clientId: Id<"clients">) => {
      if (zoneByClient.has(clientId)) return zoneByClient.get(clientId);
      if (!tenantId) return undefined;
      const zone = await firstClientCollectionZone(ctx, tenantId, clientId);
      zoneByClient.set(clientId, zone);
      return zone;
    };
    const canCollectorSeeClient = async (clientId: Id<"clients">) => {
      if (collectorZones === null) return true;
      const client = clientsById.get(clientId) ?? (await ctx.db.get(clientId));
      if (!client || client.tenantId !== tenantId) {
        throw new Error("Bill/client relationship is inconsistent");
      }
      clientsById.set(clientId, client);
      const zone = await clientZone(clientId);
      return zone !== undefined && collectorZones.includes(zone);
    };
    const paginationOpts = {
      ...args.paginationOpts,
      numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 100),
      maximumRowsRead: MAX_BILLS_PAGE_ROWS_READ,
      maximumBytesRead: MAX_BILLS_PAGE_BYTES_READ,
    };

    let page;
    const search = args.search?.trim();
    if (search && user.role !== ROLES.CUSTOMER) {
      if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
      const resolution = await resolveTenantClientSearch(ctx, tenantId, search);
      if (resolution.status !== "found") {
        return { page: [], isDone: true, continueCursor: "" };
      }
      const client = resolution.client;
      clientsById.set(client._id, client);
      if (!(await canCollectorSeeClient(client._id))) {
        return { page: [], isDone: true, continueCursor: "" };
      }
      const clientBills = args.status
        ? ctx.db
            .query("bills")
            .withIndex("by_client_period_status", (q) =>
              q
                .eq("clientId", client._id)
                .eq("year", args.year)
                .eq("month", args.month)
                .eq("status", args.status!),
            )
        : ctx.db
            .query("bills")
            .withIndex("by_client_period", (q) =>
              q
                .eq("clientId", client._id)
                .eq("year", args.year)
                .eq("month", args.month),
            );
      const clientPage = await clientBills.paginate(paginationOpts);
      if (
        clientPage.page.some(
          (bill) => bill.tenantId !== tenantId || bill.clientId !== client._id,
        )
      ) {
        throw new Error(
          "Bill search found an inconsistent tenant/client relationship",
        );
      }
      page = args.status
        ? clientPage
        : {
            ...clientPage,
            page: clientPage.page.filter((bill) => bill.status !== "void"),
          };
    } else if (user.role === ROLES.CUSTOMER) {
      if (!tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
      const own = await linkedClientForCustomer(ctx, tenantId, user._id);
      if (!own) return { page: [], isDone: true, continueCursor: "" };
      const requestedStatus = args.status;
      let customerBills = requestedStatus
        ? ctx.db
            .query("bills")
            .withIndex("by_client_period_status", (q) =>
              q
                .eq("clientId", own._id)
                .eq("year", args.year)
                .eq("month", args.month)
                .eq("status", requestedStatus),
            )
        : ctx.db
            .query("bills")
            .withIndex("by_client_period", (q) =>
              q
                .eq("clientId", own._id)
                .eq("year", args.year)
                .eq("month", args.month),
            );
      if (!requestedStatus) {
        customerBills = customerBills.filter((q) =>
          q.neq(q.field("status"), "void"),
        );
      }
      page = await customerBills.paginate(paginationOpts);
    } else {
      if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
      const requestedStatus = args.status;
      let tenantBills = requestedStatus
        ? ctx.db
            .query("bills")
            .withIndex("by_tenant_period_status", (q) =>
              q
                .eq("tenantId", tenantId)
                .eq("year", args.year)
                .eq("month", args.month)
                .eq("status", requestedStatus),
            )
        : ctx.db
            .query("bills")
            .withIndex("by_tenant_period_status", (q) =>
              q
                .eq("tenantId", tenantId)
                .eq("year", args.year)
                .eq("month", args.month),
            );
      if (!requestedStatus) {
        // Preserve the historic worklist default: voided bills are discoverable
        // through History, while an explicit status filter can request them.
        tenantBills = tenantBills.filter((q) =>
          q.neq(q.field("status"), "void"),
        );
      }
      page = await tenantBills.paginate(paginationOpts);
    }

    if (collectorZones) {
      const scopedBills = [];
      for (const bill of page.page) {
        if (bill.tenantId !== tenantId) continue;
        if (await canCollectorSeeClient(bill.clientId)) scopedBills.push(bill);
      }
      page = { ...page, page: scopedBills };
    }

    // Keep both the number of invoice rows and the payment-history reads below
    // Convex function limits. Summaries are exact when available; if a busy
    // page exceeds the shared budget, affected rows are explicitly marked
    // unavailable instead of exposing partial paid/due amounts.
    const MAX_BILL_PAGE_PAYMENT_ROWS = 3_500;
    let remainingPaymentRows = MAX_BILL_PAGE_PAYMENT_ROWS;
    let paymentBudgetExhausted = false;
    const enriched: EnrichedBillListRow[] = [];
    for (const bill of page.page) {
      if (bill.tenantId !== tenantId) continue;
      const client =
        clientsById.get(bill.clientId) ?? (await ctx.db.get(bill.clientId));
      const clientInfo =
        client?.tenantId === bill.tenantId
          ? {
              name: client.name,
              family: client.family,
              phone: client.phone,
              code: client.code,
              address: client.address,
              building: client.building,
              street: client.street,
              status: client.status,
            }
          : null;
      if (paymentBudgetExhausted) {
        enriched.push({ ...bill, clientInfo, paymentSummaryAvailable: false });
        continue;
      }
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows) {
        paymentBudgetExhausted = true;
        enriched.push({ ...bill, clientInfo, paymentSummaryAvailable: false });
        continue;
      }
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(
        payments,
      ).get(bill._id) ?? { paidAmount: 0, pendingAmount: 0 };
      enriched.push({
        ...bill,
        clientInfo,
        paymentSummaryAvailable: true,
        paidAmount,
        pendingAmount,
        dueAmount: Math.max(0, bill.total - paidAmount),
      });
    }
    // Keep the deterministic per-page order. The indexed cursor determines
    // page order; this sort only preserves numbered-first presentation within
    // each fetched page without reading the entire period.
    enriched.sort(
      (a, b) =>
        (a.number ?? Number.MAX_SAFE_INTEGER) -
          (b.number ?? Number.MAX_SAFE_INTEGER) ||
        b._creationTime - a._creationTime,
    );
    return { ...page, page: enriched };
  },
});

/**
 * Paginated collector worklist for the mobile Collect screen: open/partial
 * bills for one period, optionally filtered by a free-text query (client
 * name, family, phone, or code), and — when the signed-in staff member has
 * zone assignments — restricted to clients in THEIR zones. The zone scope is
 * enforced here on the server; the UI cannot widen it.
 *
 * Staff without any zone assignment (tenant admins / operators) see the
 * whole tenant, matching the web Bills screen. Customers are rejected —
 * they have their own bills view.
 *
 * Used only for filtered/assigned-zone requests. Those paths still use a
 * bounded candidate scan and a plain offset into its deterministic result;
 * the unfiltered tenant worklist uses the indexed Convex cursor in listCollect.
 */
/**
 * Matched open/partial collect candidates for a period — the zone filter and
 * the free-text search are applied here (server-side; the UI cannot widen
 * either). Shared by listCollect (paginated rows) and collectScope (count).
 */
async function collectCandidates(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
  zoneScope: { myZones: string[] },
  q: string | undefined,
): Promise<
  { available: true; candidates: CollectCandidate[] } | { available: false }
> {
  // Only collectable statuses: open + partial (two bounded index scans).
  const billRowsByStatus = await Promise.all(
    (["open", "partial"] as const).map((status) =>
      ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q2) =>
          q2
            .eq("tenantId", tenantId)
            .eq("year", year)
            .eq("month", month)
            .eq("status", status),
        )
        .take(MAX_COLLECTOR_BILLS_PER_STATUS + 1),
    ),
  );
  if (
    billRowsByStatus.some(
      (rows) => rows.length > MAX_COLLECTOR_BILLS_PER_STATUS,
    )
  ) {
    return { available: false };
  }
  const billRows = billRowsByStatus.flat();
  billRows.sort(
    (a, b) =>
      (a.number ?? Number.MAX_SAFE_INTEGER) -
        (b.number ?? Number.MAX_SAFE_INTEGER) ||
      b._creationTime - a._creationTime,
  );

  const needle = q?.trim().toLowerCase() ?? "";
  const parts = needle ? needle.split(/\s+/) : [];

  const matched: CollectCandidate[] = [];
  const clientsById = new Map<Id<"clients">, Doc<"clients"> | null>();
  const zonesByClient = new Map<Id<"clients">, string | undefined>();
  const zoneReadBudget = {
    assetsRemaining: MAX_COLLECTOR_TOPOLOGY_ROWS * 2,
    cabinetsRemaining: MAX_COLLECTOR_TOPOLOGY_ROWS,
  };
  for (const bill of billRows) {
    let client: Doc<"clients"> | null = null;
    if (parts.length > 0 || zoneScope.myZones.length > 0) {
      if (!clientsById.has(bill.clientId)) {
        clientsById.set(bill.clientId, await ctx.db.get(bill.clientId));
      }
      client = clientsById.get(bill.clientId) ?? null;
      if (!client || client.tenantId !== tenantId) {
        return { available: false };
      }
      if (client.status === "archived") continue;
    }
    if (parts.length > 0) {
      if (!client) return { available: false };
      const hay = [
        client.name,
        client.family ?? "",
        `${client.name} ${client.family ?? ""}`.trim(),
        client.phone ?? "",
        client.code,
      ]
        .join(" ")
        .toLowerCase();
      if (!parts.every((part) => hay.includes(part))) continue;
    }
    let zone: string | undefined;
    if (zoneScope.myZones.length > 0) {
      if (!zonesByClient.has(bill.clientId)) {
        try {
          zonesByClient.set(
            bill.clientId,
            await firstClientCollectionZone(
              ctx,
              tenantId,
              bill.clientId,
              zoneReadBudget,
            ),
          );
        } catch (error) {
          if (
            error instanceof Error &&
            /safe read budget|safe collector authorization limit|inconsistent tenant reference|invalid cabinet reference/i.test(
              error.message,
            )
          ) {
            return { available: false };
          }
          throw error;
        }
      }
      zone = zonesByClient.get(bill.clientId);
      if (!zone || !zoneScope.myZones.includes(zone)) continue;
    }
    matched.push({ bill, zone });
  }
  return { available: true, candidates: matched };
}

/**
 * Collector worklist metadata without the bills: the caller's zone scopes and
 * how many open/partial bills match the same scope+search filter that
 * listCollect applies. Lets the mobile Collect screen render its "Your
 * zones" note and "N open" counter without attaching them to a paginated
 * query (convex-react flattens paginated results into the row array). Same
 * authorization as listCollect.
 */
export const collectScope = query({
  args: {
    year: v.number(),
    month: v.number(),
    q: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) {
      throw new Error("Forbidden: customers use their own bills screen");
    }
    canCollect(user);
    if (!tenantId)
      return { available: true as const, zones: [] as string[], total: 0 };
    const search = args.q?.trim();
    let zoneScope: { myZones: string[] };
    if (!search) {
      const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!assigned.available)
        return { available: false as const, zones: [] as string[] };
      if (assigned.zones.length > 0) {
        // A zone-specific exact count needs a maintained client-zone aggregate.
        // Return the scoped rows without scanning the tenant's full topology.
        return { available: true as const, zones: assigned.zones, total: null };
      }
      if (await periodAnalyticsRollupReady(ctx)) {
        return {
          available: true as const,
          zones: assigned.zones,
          total: await countTenantCollectableBillRecords(
            ctx,
            tenantId,
            args.year,
            args.month,
          ),
        };
      }
      zoneScope = { myZones: assigned.zones };
    } else {
      const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!assigned.available)
        return { available: false as const, zones: [] as string[] };
      const resolution = await resolveTenantClientSearch(ctx, tenantId, search);
      if (resolution.status === "found") {
        if (resolution.client.status === "archived") {
          return { available: true as const, zones: assigned.zones, total: 0 };
        }
        if (assigned.zones.length > 0) {
          const zone = await firstClientCollectionZone(
            ctx,
            tenantId,
            resolution.client._id,
          );
          if (!zone || !assigned.zones.includes(zone)) {
            return {
              available: true as const,
              zones: assigned.zones,
              total: 0,
            };
          }
        }
        const rows = await ctx.db
          .query("bills")
          .withIndex("by_client_period", (q) =>
            q
              .eq("clientId", resolution.client._id)
              .eq("year", args.year)
              .eq("month", args.month),
          )
          .take(MAX_COLLECTOR_BILLS_PER_STATUS * 2 + 1);
        if (
          rows.some(
            (bill) =>
              bill.tenantId !== tenantId ||
              bill.clientId !== resolution.client._id,
          )
        ) {
          return { available: false as const, zones: assigned.zones };
        }
        return {
          available: true as const,
          zones: assigned.zones,
          total:
            rows.length > MAX_COLLECTOR_BILLS_PER_STATUS * 2
              ? null
              : rows.filter(
                  (bill) => bill.status === "open" || bill.status === "partial",
                ).length,
        };
      }
      zoneScope = { myZones: assigned.zones };
    }
    const result = await collectCandidates(
      ctx,
      tenantId,
      args.year,
      args.month,
      zoneScope,
      search,
    );
    if (!result.available)
      return { available: false as const, zones: zoneScope.myZones };
    return {
      available: true as const,
      zones: zoneScope.myZones,
      total: result.candidates.length,
    };
  },
});

export const listCollect = query({
  args: {
    year: v.number(),
    month: v.number(),
    q: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) {
      throw new Error("Forbidden: customers use their own bills screen");
    }
    canCollect(user);
    const empty = {
      available: true as const,
      page: [] as CollectRow[],
      isDone: true,
      continueCursor: "0",
      total: 0,
      zones: [] as string[],
    };
    if (!tenantId) return empty;

    const search = args.q?.trim();
    let zones: string[];
    let searchedClient: Doc<"clients"> | null = null;
    let searchedClientZone: string | undefined;
    if (search) {
      const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!assigned.available) {
        return { ...empty, available: false as const };
      }
      zones = assigned.zones;
      const resolution = await resolveTenantClientSearch(ctx, tenantId, search);
      if (resolution.status === "found") {
        searchedClient = resolution.client;
        if (searchedClient.status === "archived") {
          return { ...empty, zones, total: 0 };
        }
        if (zones.length > 0) {
          searchedClientZone = await firstClientCollectionZone(
            ctx,
            tenantId,
            searchedClient._id,
          );
          if (!searchedClientZone || !zones.includes(searchedClientZone)) {
            return { ...empty, zones, total: 0 };
          }
        }
      }
    } else {
      const assigned = await collectorAssignedZones(ctx, tenantId, user._id);
      if (!assigned.available) {
        return { ...empty, available: false as const };
      }
      zones = assigned.zones;
    }
    const requestedPageSize = Math.min(
      Math.max(1, args.paginationOpts.numItems),
      50,
    );
    // Resolving service topology is bounded per bill; keep the worst-case
    // asset/cabinet reads under the function budget for zone-scoped pages.
    const numItems =
      zones.length > 0 ? Math.min(requestedPageSize, 25) : requestedPageSize;
    let page: CollectCandidate[];
    let isDone: boolean;
    let continueCursor: string;
    let total: number | null;

    const clientsById = new Map<Id<"clients">, Doc<"clients">>();
    const zonesByClient = new Map<Id<"clients">, string | undefined>();
    if (!search) {
      // A single indexed period cursor replaces the old full-period collect.
      // Convex permits only one paginate() call per function execution, so
      // settled/void rows are filtered from this bounded source page.
      const sourcePage = await ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("year", args.year)
            .eq("month", args.month),
        )
        .order("asc")
        .paginate({
          ...args.paginationOpts,
          numItems,
          maximumRowsRead: MAX_COLLECTOR_BILLS_PER_STATUS,
          maximumBytesRead: MAX_BILLS_PAGE_BYTES_READ,
        });
      page = [];
      for (const bill of sourcePage.page) {
        if (bill.status !== "open" && bill.status !== "partial") continue;
        let client = clientsById.get(bill.clientId);
        if (!client) {
          client = (await ctx.db.get(bill.clientId)) ?? undefined;
          if (!client || client.tenantId !== tenantId) {
            return { ...empty, available: false as const, zones };
          }
          clientsById.set(client._id, client);
        }
        let zone: string | undefined;
        if (zones.length > 0) {
          if (!zonesByClient.has(client._id)) {
            zonesByClient.set(
              client._id,
              await firstClientCollectionZone(ctx, tenantId, client._id),
            );
          }
          zone = zonesByClient.get(client._id);
        }
        if (zones.length > 0 && (!zone || !zones.includes(zone))) continue;
        page.push({ bill, zone });
      }
      isDone = sourcePage.isDone;
      continueCursor = sourcePage.continueCursor;
      total = null;
    } else if (searchedClient) {
      clientsById.set(searchedClient._id, searchedClient);
      const clientPage = await ctx.db
        .query("bills")
        .withIndex("by_client_period", (q) =>
          q
            .eq("clientId", searchedClient._id)
            .eq("year", args.year)
            .eq("month", args.month),
        )
        .paginate({
          ...args.paginationOpts,
          numItems,
          maximumRowsRead: MAX_COLLECTOR_BILLS_PER_STATUS,
          maximumBytesRead: MAX_BILLS_PAGE_BYTES_READ,
        });
      if (
        clientPage.page.some(
          (bill) =>
            bill.tenantId !== tenantId || bill.clientId !== searchedClient?._id,
        )
      ) {
        return { ...empty, available: false as const, zones };
      }
      page = clientPage.page
        .filter((bill) => bill.status === "open" || bill.status === "partial")
        .map((bill) => ({ bill, zone: searchedClientZone }));
      isDone = clientPage.isDone;
      continueCursor = clientPage.continueCursor;
      total = null;
    } else {
      // Search still uses the bounded candidate resolver. A complete indexed
      // text-search-to-bills feed needs a cursor contract across two tables.
      const result = await collectCandidates(
        ctx,
        tenantId,
        args.year,
        args.month,
        { myZones: zones },
        search,
      );
      if (!result.available) {
        return { ...empty, available: false as const, zones };
      }
      const matched = result.candidates;
      const cursorOffset = Math.max(
        0,
        Number.parseInt(args.paginationOpts.cursor ?? "0", 10) || 0,
      );
      const pageStart =
        cursorOffset >= matched.length ? matched.length : cursorOffset;
      page = matched.slice(pageStart, pageStart + numItems);
      isDone = pageStart + page.length >= matched.length;
      continueCursor = String(pageStart + page.length);
      total = matched.length;
    }

    // Enrich ONLY the returned page (client identity + live payment state)
    // so loading more stays cheap regardless of tenant size.
    const rows: CollectRow[] = [];
    let remainingPaymentRows = MAX_COLLECTOR_PAGE_PAYMENT_ROWS;
    const connectionsByClient = new Map<
      Id<"clients">,
      Awaited<ReturnType<typeof collectClientConnections>>
    >();
    for (const { bill, zone } of page) {
      const client =
        clientsById.get(bill.clientId) ?? (await ctx.db.get(bill.clientId));
      if (!client || client.tenantId !== tenantId) {
        return {
          ...empty,
          available: false as const,
          zones,
        };
      }
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows) {
        return {
          ...empty,
          available: false as const,
          zones,
        };
      }
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(
        payments,
      ).get(bill._id) ?? { paidAmount: 0, pendingAmount: 0 };
      let connectionSummary = connectionsByClient.get(client._id);
      if (!connectionSummary) {
        connectionSummary = await collectClientConnections(
          ctx,
          tenantId,
          client._id,
        );
        connectionsByClient.set(client._id, connectionSummary);
      }
      rows.push({
        _id: bill._id,
        _creationTime: bill._creationTime,
        number: bill.number,
        year: bill.year,
        month: bill.month,
        currency: bill.currency,
        status: bill.status,
        total: bill.total,
        dueDate: bill.dueDate,
        updatedAt: bill.updatedAt,
        paidAmount,
        pendingAmount,
        dueAmount: Math.max(0, bill.total - paidAmount - pendingAmount),
        client: {
          _id: client._id,
          code: client.code,
          name: client.name,
          family: client.family,
          phone: client.phone,
        },
        ...connectionSummary,
        zone,
      });
    }

    return {
      available: true as const,
      page: rows,
      isDone,
      continueCursor,
      total,
      zones,
    };
  },
});

/** One row of the collector worklist (see listCollect). */
type CollectCandidate = {
  bill: Doc<"bills">;
  zone: string | undefined;
};

/**
 * Shapes of the paginated worklist returned by listCollect — mirrors the
 * fields the mobile Collect screen renders plus the joined client identity
 * and distribution zone.
 */
type CollectRow = {
  _id: Id<"bills">;
  _creationTime: number;
  number: number | undefined;
  year: number;
  month: number;
  currency: "USD" | "LBP";
  status: Doc<"bills">["status"];
  total: number;
  dueDate: number | undefined;
  updatedAt: number;
  paidAmount: number;
  pendingAmount: number;
  dueAmount: number;
  client: {
    _id: Id<"clients">;
    code: string;
    name: string;
    family: string | undefined;
    phone: string | undefined;
  } | null;
  connections: Array<{
    kind: "electricity" | "tv";
    code: string;
    type?: string;
    status: "active" | "suspended" | "archived";
    cabinetCode: string;
    cabinetName: string;
  }>;
  connectionCount: number;
  hasMoreConnections: boolean;
  zone: string | undefined;
};

const MAX_COLLECT_CLIENT_CONNECTIONS = 5;

async function collectClientConnections(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
) {
  const limit = MAX_COLLECT_CLIENT_CONNECTIONS + 1;
  const [switches, cables] = await Promise.all([
    ctx.db
      .query("switches")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(limit),
    ctx.db
      .query("tvCables")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(limit),
  ]);
  if (
    switches.some(
      (row) => row.tenantId !== tenantId || row.clientId !== clientId,
    ) ||
    cables.some((row) => row.tenantId !== tenantId || row.clientId !== clientId)
  ) {
    throw new Error("Client network relationships are inconsistent");
  }

  const joined = await Promise.all([
    ...switches.map(async (row) => {
      const cabinet = await ctx.db.get(row.cabinetId);
      if (
        !cabinet ||
        cabinet.tenantId !== tenantId ||
        cabinet.kind !== "electricity"
      ) {
        throw new Error("Client switch cabinet relationship is inconsistent");
      }
      return {
        kind: "electricity" as const,
        code: row.code,
        type: row.type,
        status: row.status,
        cabinetCode: cabinet.code,
        cabinetName: cabinet.name,
      };
    }),
    ...cables.map(async (row) => {
      const cabinet = await ctx.db.get(row.cabinetId);
      if (!cabinet || cabinet.tenantId !== tenantId || cabinet.kind !== "tv") {
        throw new Error("Client cable cabinet relationship is inconsistent");
      }
      return {
        kind: "tv" as const,
        code: row.code,
        status: row.status,
        cabinetCode: cabinet.code,
        cabinetName: cabinet.name,
      };
    }),
  ]);
  const connections = joined.slice(0, MAX_COLLECT_CLIENT_CONNECTIONS);
  return {
    connections,
    connectionCount: connections.length,
    hasMoreConnections:
      joined.length > connections.length ||
      switches.length === limit ||
      cables.length === limit,
  };
}

export const listForClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER && !isStaffRole(user.role)) {
      throw new Error("Forbidden: bills are not available to this role");
    }
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (
      user.role === ROLES.CUSTOMER &&
      (client.userId !== user._id || client.tenantId !== tenantId)
    )
      return [];
    if (
      user.role !== ROLES.CUSTOMER &&
      (!tenantId || client.tenantId !== tenantId)
    ) {
      return [];
    }
    if (
      user.role === ROLES.COLLECTOR &&
      tenantId &&
      !(await collectorCanAccessClient(ctx, user, tenantId, client._id))
    ) {
      return [];
    }
    const rows = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .take(6);
    return rows.filter((bill) => bill.tenantId === client.tenantId);
  },
});

export const get = query({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const bill = await ctx.db.get(args.id);
    if (!bill) return null;
    const client = await ctx.db.get(bill.clientId);
    if (!client || client.tenantId !== bill.tenantId) return null;
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId)
        return null;
      return bill;
    }
    if (!tenantId || bill.tenantId !== tenantId || !isStaffRole(user.role))
      return null;
    if (!(await collectorCanAccessClient(ctx, user, tenantId, client._id))) {
      return null;
    }
    return bill;
  },
});

/**
 * Full bill context for the detail screen: bill + client + settings + live
 * payment state (paidAmount/dueAmount from approved payments).
 */
export const detail = query({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const bill = await ctx.db.get(args.id);
    if (!bill) return null;
    const client = await ctx.db.get(bill.clientId);
    if (!client || client.tenantId !== bill.tenantId) return null;
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId)
        return null;
    } else if (
      !tenantId ||
      bill.tenantId !== tenantId ||
      !isStaffRole(user.role)
    ) {
      return null;
    }
    if (user.role !== ROLES.CUSTOMER) {
      if (!(await collectorCanAccessClient(ctx, user, tenantId, client._id))) {
        return null;
      }
    }

    const MAX_BILL_DETAIL_PAYMENT_ROWS = MAX_BALANCE_HISTORY_DOCUMENTS;
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", bill._id))
      .take(MAX_BILL_DETAIL_PAYMENT_ROWS + 1);
    if (payments.length > MAX_BILL_DETAIL_PAYMENT_ROWS)
      return { available: false as const };
    assertBillPaymentLinks(bill, payments);
    const { paidAmount, pendingAmount } = aggregatePaymentsByBill(payments).get(
      bill._id,
    ) ?? { paidAmount: 0, pendingAmount: 0 };

    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", bill.tenantId))
      .unique();

    return {
      available: true as const,
      bill,
      client: client
        ? {
            _id: client._id,
            name: client.name,
            family: client.family,
            code: client.code,
            address: client.address,
            building: client.building,
            street: client.street,
          }
        : null,
      settings: settings
        ? {
            currency: settings.currency,
            stationStatus: settings.stationStatus,
            billDueDays: settings.billDueDays,
          }
        : null,
      paidAmount,
      pendingAmount,
      dueAmount: Math.max(0, bill.total - paidAmount),
      payments: payments
        .filter((p) => p.status !== "rejected")
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((p) => ({
          _id: p._id,
          amount: p.amount,
          currency: p.currency,
          method: p.method,
          status: p.status,
          createdAt: p.createdAt,
        })),
    };
  },
});

/**
 * Bills for one client enriched with live payment state — used by the
 * client detail bills tab (accumulate unpaid, settle-previous flow).
 */
export const listForClientWithState = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return { available: true as const, bills: [] };
    if (
      user.role === ROLES.CUSTOMER &&
      (client.userId !== user._id || client.tenantId !== tenantId)
    ) {
      return { available: true as const, bills: [] };
    }
    if (user.role !== ROLES.CUSTOMER && client.tenantId !== tenantId) {
      return { available: true as const, bills: [] };
    }
    if (user.role !== ROLES.CUSTOMER) canCollect(user);
    if (user.role === ROLES.COLLECTOR) {
      if (
        !tenantId ||
        !(await collectorCanAccessClient(ctx, user, tenantId, client._id))
      ) {
        return { available: true as const, bills: [] };
      }
    }
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .take(1_001);
    if (bills.length > 1_000) return { available: false as const };
    if (bills.some((bill) => bill.tenantId !== client.tenantId))
      return { available: false as const };
    const active = bills.filter((bill) => bill.status !== "void");
    let remainingPaymentRows = MAX_BALANCE_HISTORY_DOCUMENTS;
    const out: Array<{
      _id: Id<"bills">;
      year: number;
      month: number;
      number?: number;
      currency: string;
      lines: Doc<"bills">["lines"];
      total: number;
      totalUsd?: number;
      usdToLbpRate?: number;
      kwh?: number;
      status: Doc<"bills">["status"];
      dueDate?: number;
      createdAt: number;
      paidAmount: number;
      pendingAmount: number;
      dueAmount: number;
    }> = [];
    for (const bill of active) {
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows)
        return { available: false as const };
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(
        payments,
      ).get(bill._id) ?? { paidAmount: 0, pendingAmount: 0 };
      out.push({
        _id: bill._id,
        year: bill.year,
        month: bill.month,
        number: bill.number,
        currency: bill.currency,
        lines: bill.lines,
        total: bill.total,
        totalUsd: bill.totalUsd,
        usdToLbpRate: bill.usdToLbpRate,
        kwh: bill.kwh,
        status: bill.status,
        dueDate: bill.dueDate,
        createdAt: bill.createdAt,
        paidAmount,
        pendingAmount,
        dueAmount: Math.max(0, bill.total - paidAmount),
      });
    }
    // Oldest first so "previous unpaid" logic reads naturally.
    return {
      available: true as const,
      bills: out.sort((a, b) => a.year - b.year || a.month - b.month),
    };
  },
});

/** Cursor-paginated client bill history for the web Client Detail screen.
 * Payment summaries are computed from each page under one shared read budget;
 * an individual row without complete payment history exposes no partial sums. */
export const listForClientWithStatePage = query({
  args: {
    clientId: v.id("clients"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(
    v.object({
      _id: v.id("bills"),
      year: v.number(),
      month: v.number(),
      number: v.optional(v.number()),
      currency: currencyValidator,
      total: v.number(),
      kwh: v.optional(v.number()),
      status: v.union(
        v.literal("open"),
        v.literal("partial"),
        v.literal("paid"),
        v.literal("void"),
      ),
      dueDate: v.optional(v.number()),
      createdAt: v.number(),
      paymentSummaryAvailable: v.boolean(),
      paidAmount: v.optional(v.number()),
      pendingAmount: v.optional(v.number()),
      dueAmount: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return { page: [], isDone: true, continueCursor: "" };
    if (user.role === ROLES.CUSTOMER) {
      if (client.userId !== user._id || client.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
    } else if (client.tenantId !== tenantId) {
      return { page: [], isDone: true, continueCursor: "" };
    } else {
      canManageClients(user);
    }

    const result = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", client._id))
      .paginate({
        ...args.paginationOpts,
        numItems: Math.max(
          1,
          Math.min(args.paginationOpts.numItems, CLIENT_BILL_HISTORY_PAGE_SIZE),
        ),
      });
    if (
      result.page.some(
        (bill) =>
          bill.tenantId !== client.tenantId || bill.clientId !== client._id,
      )
    ) {
      throw new Error(
        "Client bill history contains an inconsistent tenant or client link",
      );
    }

    let remainingPaymentRows = CLIENT_BILL_PAGE_PAYMENT_BUDGET;
    let paymentBudgetExceeded = false;
    const page = [];
    for (const bill of result.page) {
      if (bill.status === "void" || paymentBudgetExceeded) {
        page.push({
          _id: bill._id,
          year: bill.year,
          month: bill.month,
          number: bill.number,
          currency: bill.currency,
          total: bill.total,
          kwh: bill.kwh,
          status: bill.status,
          dueDate: bill.dueDate,
          createdAt: bill.createdAt,
          paymentSummaryAvailable: false,
        });
        continue;
      }
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows) {
        remainingPaymentRows = 0;
        paymentBudgetExceeded = true;
        page.push({
          _id: bill._id,
          year: bill.year,
          month: bill.month,
          number: bill.number,
          currency: bill.currency,
          total: bill.total,
          kwh: bill.kwh,
          status: bill.status,
          dueDate: bill.dueDate,
          createdAt: bill.createdAt,
          paymentSummaryAvailable: false,
        });
        continue;
      }
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(
        payments,
      ).get(bill._id) ?? { paidAmount: 0, pendingAmount: 0 };
      page.push({
        _id: bill._id,
        year: bill.year,
        month: bill.month,
        number: bill.number,
        currency: bill.currency,
        total: bill.total,
        kwh: bill.kwh,
        status: bill.status,
        dueDate: bill.dueDate,
        createdAt: bill.createdAt,
        paymentSummaryAvailable: true,
        paidAmount,
        pendingAmount,
        dueAmount: Math.max(0, bill.total - paidAmount),
      });
    }
    return { ...result, page };
  },
});

/**
 * Distinct (year, month) periods that have bills in the tenant, newest
 * first, with counts — powers the "jump to period" helper on the Bills
 * screen so bills from other months (e.g. a bill seen on a client page)
 * are discoverable even when the period selector points elsewhere.
 */
export const listPeriods = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { available: true as const, periods: [] };
    }
    if (await billPeriodDirectoryRollupReady(ctx)) {
      return await queryTenantBillPeriodDirectory(ctx, tenantId);
    }
    const MAX_BILLS_FOR_PERIOD_LIST = 8_000;
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_BILLS_FOR_PERIOD_LIST + 1);
    if (bills.length > MAX_BILLS_FOR_PERIOD_LIST) {
      return { available: false as const, periods: [] };
    }
    const counts = new Map<
      string,
      { year: number; month: number; count: number }
    >();
    for (const b of bills) {
      const key = `${b.year}-${b.month}`;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { year: b.year, month: b.month, count: 1 });
    }
    return {
      available: true as const,
      periods: [...counts.values()].sort(
        (a, b) => b.year - a.year || b.month - a.month,
      ),
    };
  },
});

const MAX_BILLS_FOR_PERIOD_TOTALS = 8_000;

export const totalsByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { available: true as const, totals: [] };
    }
    if (await periodAnalyticsRollupReady(ctx)) {
      return await queryTenantBillPeriodTotals(
        ctx,
        tenantId,
        args.year,
        args.month,
      );
    }
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q
          .eq("tenantId", tenantId)
          .eq("year", args.year)
          .eq("month", args.month),
      )
      .take(MAX_BILLS_FOR_PERIOD_TOTALS + 1);
    if (bills.length > MAX_BILLS_FOR_PERIOD_TOTALS) {
      return { available: false as const, totals: [] };
    }
    const active = bills.filter((b) => b.status !== "void");
    const byCurrency = new Map<
      string,
      { total: number; open: number; paid: number; count: number }
    >();
    for (const bill of active) {
      if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
        throw new Error(
          "Period bill totals contain an invalid amount; review is required",
        );
      }
      const totals = byCurrency.get(bill.currency) ?? {
        total: 0,
        open: 0,
        paid: 0,
        count: 0,
      };
      totals.total += bill.total;
      if (bill.status === "open") totals.open += bill.total;
      if (bill.status === "paid") totals.paid += bill.total;
      totals.count += 1;
      if (
        ![totals.total, totals.open, totals.paid].every(Number.isSafeInteger)
      ) {
        throw new Error(
          `Period bill totals exceed safe integer cents: ${bill.currency}`,
        );
      }
      byCurrency.set(bill.currency, totals);
    }
    return {
      available: true as const,
      totals: [...byCurrency]
        .map(([currency, totals]) => ({ currency, ...totals }))
        .sort((a, b) => a.currency.localeCompare(b.currency)),
    };
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

async function logEvent(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  type: string,
  entity: string,
  entityId: Id<"bills"> | Id<"payments">,
  clientId: Id<"clients"> | undefined,
  summary?: string,
  actorId?: Id<"users">,
) {
  await writeEvent(ctx, {
    tenantId,
    type,
    entity,
    entityId,
    clientId,
    actorId,
    at: Date.now(),
    summary,
  });
}

/**
 * Generate bills for an explicit subset of clients, reading strictly per
 * client via the by_client indexes (clients → cables/switches → readings →
 * period bills). Ten-client pages stay within transaction limits even when
 * clients approach the per-client asset and history caps. Every caller must
 * provide explicit IDs; the production job pages tenant clients before use.
 * Mirrors generateBillsForPeriodCore's line composition exactly.
 */
async function generateForClientSubset(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
  clientIds: Id<"clients">[],
  settings: Doc<"settings">,
  actorId?: Id<"users">,
): Promise<{ created: number; skipped: number }> {
  if (clientIds.length === 0) return { created: 0, skipped: 0 };
  const usdToLbpRate = settings.usdToLbpRate;
  if (typeof usdToLbpRate !== "number" || !Number.isFinite(usdToLbpRate) || usdToLbpRate <= 0) {
    throw new Error("Set a positive USD → LBP exchange rate before generating bills");
  }

  let created = 0;
  let skipped = 0;

  const MAX_ASSETS_PER_CLIENT = 100;
  const MAX_READINGS_PER_CLIENT_PERIOD = 500;
  const hasValidatedClientBalanceRollup = await clientBalanceRollupReady(ctx);

  for (const clientId of clientIds) {
    const client = await ctx.db.get(clientId);
    // Waived clients are exempt from billing entirely; suspended/archived too.
    if (!client || client.tenantId !== tenantId) continue;
    if (client.status !== "active" || isWaived(client)) continue;

    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(MAX_ASSETS_PER_CLIENT + 1);
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(MAX_ASSETS_PER_CLIENT + 1);
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_client_period", (q) =>
        q.eq("clientId", clientId).eq("year", year).eq("month", month),
      )
      .take(MAX_READINGS_PER_CLIENT_PERIOD + 1);

    if (
      cables.length > MAX_ASSETS_PER_CLIENT ||
      switches.length > MAX_ASSETS_PER_CLIENT ||
      readings.length > MAX_READINGS_PER_CLIENT_PERIOD
    ) {
      throw new Error(
        "Client has too much billing history for one safe generation page",
      );
    }
    if (
      cables.some((cable) => cable.tenantId !== tenantId) ||
      switches.some((networkSwitch) => networkSwitch.tenantId !== tenantId) ||
      readings.some(
        (reading) =>
          reading.tenantId !== tenantId || reading.clientId !== clientId,
      )
    ) {
      throw new Error(
        "Client billing records contain an inconsistent tenant relationship",
      );
    }

    const existingStatuses = await Promise.all([
      ctx.db
        .query("bills")
        .withIndex("by_client_period_status", (q) =>
          q
            .eq("clientId", clientId)
            .eq("year", year)
            .eq("month", month)
            .eq("status", "open"),
        )
        .first(),
      ctx.db
        .query("bills")
        .withIndex("by_client_period_status", (q) =>
          q
            .eq("clientId", clientId)
            .eq("year", year)
            .eq("month", month)
            .eq("status", "partial"),
        )
        .first(),
      ctx.db
        .query("bills")
        .withIndex("by_client_period_status", (q) =>
          q
            .eq("clientId", clientId)
            .eq("year", year)
            .eq("month", month)
            .eq("status", "paid"),
        )
        .first(),
    ]);
    if (existingStatuses.some(Boolean)) {
      skipped++;
      continue;
    }

    const internetCables = await ctx.db
      .query("internetCables")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .take(MAX_ASSETS_PER_CLIENT + 1);
    if (internetCables.length > MAX_ASSETS_PER_CLIENT)
      throw new Error("Too many Internet cables for one billing page");
    const internet = [];
    for (const cable of internetCables) {
      if (cable.tenantId !== tenantId)
        throw new Error("Invalid Internet cable tenant");
      if (cable.status !== "active" || cable.waived) continue;
      const periodKey = `${year}-${String(month).padStart(2, "0")}`;
      const plan = await ctx.db.get(internetPlanForMonth(cable, periodKey));
      if (!plan || plan.tenantId !== tenantId)
        throw new Error("Invalid Internet plan");
      internet.push({
        ...cable,
        name: plan.name,
        allowanceGb: plan.allowanceGb,
        monthlyPrice: plan.monthlyPrice,
        currency: plan.currency ?? "USD",
      });
    }
    const draftLines = buildBillDraftLines(
      {
        cables: cables.filter((c) => c.status === "active"),
        switches: switches.filter((s) => s.status === "active"),
        readings,
        internet,
      },
      settings,
      { year, month },
    );

    // Lines are composed by the shared pure builder (lib/bill-draft.ts);
    // computeBillLines only adds VAT on top.
    const computed = computeBillLines({
      lines: draftLines,
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: settings.vatEnabled ? (settings.vatRatePercent ?? 0) : 0,
      usdToLbpRate,
    });

    // A client with no billable items (no active cables, no fixed switches,
    // no consumption readings) gets no bill rather than an uncollectable $0.00 one.
    if (computed.total <= 0 || computed.lines.length === 0) {
      continue;
    }

    let previousBalanceDue = client.balanceDue;
    if (hasValidatedClientBalanceRollup) {
      const balanceByCurrency = await queryClientBalanceRollup(
        ctx,
        tenantId,
        client._id,
      );
      previousBalanceDue = balanceByCurrency.reduce(
        (sum, row) => sum + row.amount,
        0,
      );
    }
    const nextBalanceDue = previousBalanceDue + computed.total;
    if (
      !Number.isSafeInteger(previousBalanceDue) ||
      previousBalanceDue < 0 ||
      !Number.isSafeInteger(nextBalanceDue) ||
      nextBalanceDue < 0
    ) {
      throw new Error(
        "Client balance exceeds safe integer cents during bill generation",
      );
    }

    // Government-shared sequential number — allocated inside this mutation so
    // concurrent runs each get distinct, strictly increasing values.
    const number = await allocateBillNumber(ctx, tenantId);

    // Payment deadline from tenant settings (defaults to the 1st of next
    // month + 20 days) so overdue flagging/collections work per bill.
    const dueDays = settings.billDueDays ?? 20;
    const dueDate = new Date(year, month, 1).getTime() + dueDays * 86_400_000;

    const billId = await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year,
      month,
      number,
      // Bills settle in LBP; USD is a snapshot equivalent from the generation rate.
      currency: "LBP",
      lines: computed.lines,
      total: computed.total,
      totalUsd: computed.totalUsd,
      usdToLbpRate,
      kwh: computed.kwh ?? undefined,
      status: "open",
      dueDate,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await ctx.db.patch(client._id, { balanceDue: nextBalanceDue });

    await logEvent(
      ctx,
      tenantId,
      "bill.created",
      "bills",
      billId,
      clientId,
      `Bill for ${month}/${year}: ${(computed.total / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })} LBP (${(computed.totalUsd / 100).toFixed(2)} USD)`,
      actorId,
    );
    created++;
  }

  return { created, skipped };
}

export async function generateBillsForPeriodCore(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
  clientIds: Id<"clients">[],
  actorId?: Id<"users">,
): Promise<{ created: number; skipped: number }> {
  requireBillingPeriod(year, month);
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (!settings) throw new Error("Tenant settings missing");

  return generateForClientSubset(
    ctx,
    tenantId,
    year,
    month,
    clientIds,
    settings,
    actorId,
  );
}

/**
 * Generate one bounded batch of bills for a period. The authenticated caller
 * supplies at most 10 client IDs; foreign-tenant and non-billable clients are
 * ignored by the shared core. Repeated batches are safe: clients that already
 * have a non-void bill for the period are skipped.
 */
export const generateForPeriod = aggregateMutation({
  args: {
    year: v.number(),
    month: v.number(),
    clientIds: v.array(v.id("clients")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    requireBillingPeriod(args.year, args.month);
    if (args.clientIds.length > MAX_BILL_GENERATION_CLIENT_PAGE) {
      throw new Error(
        `Generate at most ${MAX_BILL_GENERATION_CLIENT_PAGE} clients per batch`,
      );
    }
    const clientIds = [...new Set(args.clientIds)];
    return await generateBillsForPeriodCore(
      ctx,
      tenantId,
      args.year,
      args.month,
      clientIds,
      user._id,
    );
  },
});

const generationJobResultValidator = v.object({
  _id: v.id("billGenerationJobs"),
  status: v.union(
    v.literal("queued"),
    v.literal("processing"),
    v.literal("completed"),
    v.literal("failed"),
  ),
  processedClients: v.number(),
  createdBills: v.number(),
  skippedBills: v.number(),
  error: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

/** Latest durable generation status for the selected tenant and period. */
export const generationJobForPeriod = query({
  args: { year: v.number(), month: v.number() },
  returns: v.union(v.null(), generationJobResultValidator),
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return null;
    const job = await ctx.db
      .query("billGenerationJobs")
      .withIndex("by_tenant_period_created", (q) =>
        q
          .eq("tenantId", tenantId)
          .eq("year", args.year)
          .eq("month", args.month),
      )
      .order("desc")
      .first();
    if (!job) return null;
    return {
      _id: job._id,
      status: job.status,
      processedClients: job.processedClients,
      createdBills: job.createdBills,
      skippedBills: job.skippedBills,
      error: job.error,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    };
  },
});

/** Start or reuse the active tenant/period job; never accepts client IDs. */
export const startGenerationJob = mutation({
  args: { year: v.number(), month: v.number() },
  returns: v.object({
    jobId: v.id("billGenerationJobs"),
    existing: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    requireBillingPeriod(args.year, args.month);

    for (const status of ["queued", "processing"] as const) {
      const active = await ctx.db
        .query("billGenerationJobs")
        .withIndex("by_tenant_period_status", (q) =>
          q
            .eq("tenantId", tenantId)
            .eq("year", args.year)
            .eq("month", args.month)
            .eq("status", status),
        )
        .first();
      if (active) return { jobId: active._id, existing: true };
    }

    const now = Date.now();
    const jobId = await ctx.db.insert("billGenerationJobs", {
      tenantId,
      startedBy: user._id,
      year: args.year,
      month: args.month,
      status: "queued",
      cursor: null,
      processedClients: 0,
      createdBills: 0,
      skippedBills: 0,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.bills.runGenerationJob, { jobId });
    return { jobId, existing: false };
  },
});

/** One atomic, bounded page: bill writes and cursor advancement commit together. */
export const processGenerationJobPage = aggregateInternalMutation({
  args: { jobId: v.id("billGenerationJobs") },
  returns: v.object({ done: v.boolean() }),
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (!job || job.status === "completed" || job.status === "failed")
      return { done: true };
    const tenant = await ctx.db.get(job.tenantId);
    if (!tenant || tenant.archived || tenant.deletionStartedAt !== undefined) {
      throw new Error("Bill generation workspace is unavailable");
    }

    const page = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", job.tenantId))
      .order("asc")
      .paginate({
        numItems: MAX_BILL_GENERATION_CLIENT_PAGE,
        cursor: job.cursor ?? null,
      });
    const result = await generateBillsForPeriodCore(
      ctx,
      job.tenantId,
      job.year,
      job.month,
      page.page.map((client) => client._id),
      job.startedBy,
    );
    const done = page.isDone;
    await ctx.db.patch(jobId, {
      status: done ? "completed" : "processing",
      cursor: page.continueCursor,
      processedClients: job.processedClients + page.page.length,
      createdBills: job.createdBills + result.created,
      skippedBills: job.skippedBills + result.skipped,
      updatedAt: Date.now(),
      error: undefined,
    });
    // Queue the next page in the same transaction as its bills/cursor update.
    // If the outer action exits after this mutation commits, durable progress
    // already has its continuation and cannot be stranded between steps.
    if (!done) {
      await ctx.scheduler.runAfter(0, internal.bills.runGenerationJob, {
        jobId,
      });
    }
    return { done };
  },
});

export const failGenerationJob = internalMutation({
  args: { jobId: v.id("billGenerationJobs") },
  returns: v.null(),
  handler: async (ctx, { jobId }) => {
    const job = await ctx.db.get(jobId);
    if (job && job.status !== "completed" && job.status !== "failed") {
      await ctx.db.patch(jobId, {
        status: "failed",
        error:
          "Bill generation stopped safely. Review the tenant data, then retry.",
        updatedAt: Date.now(),
      });
    }
    return null;
  },
});

export const runGenerationJob = internalAction({
  args: { jobId: v.id("billGenerationJobs") },
  returns: v.null(),
  handler: async (ctx, { jobId }) => {
    try {
      await ctx.runMutation(internal.bills.processGenerationJobPage, { jobId });
    } catch {
      await ctx.runMutation(internal.bills.failGenerationJob, { jobId });
    }
    return null;
  },
});

/** Internal: generate bills without permission checks (demo seeding). */
export const generateForPeriodInternal = aggregateInternalMutation({
  args: {
    tenantId: v.id("tenants"),
    year: v.number(),
    month: v.number(),
    clientIds: v.array(v.id("clients")),
  },
  handler: async (ctx, args) => {
    if (args.clientIds.length > MAX_BILL_GENERATION_CLIENT_PAGE) {
      throw new Error(
        `Demo generation is limited to ${MAX_BILL_GENERATION_CLIENT_PAGE} explicit clients`,
      );
    }
    return await generateBillsForPeriodCore(
      ctx,
      args.tenantId,
      args.year,
      args.month,
      [...new Set(args.clientIds)],
    );
  },
});

/**
 * Internal: generate bills for an explicit subset of the tenant's clients —
 * the bulk demo seeder splits clients into bounded 10-client transactions to
 * stay under per-transaction op limits.
 */
export const generateForPeriodChunk = aggregateInternalMutation({
  args: {
    tenantId: v.id("tenants"),
    year: v.number(),
    month: v.number(),
    clientIds: v.array(v.id("clients")),
  },
  handler: async (ctx, args) => {
    if (args.clientIds.length > MAX_BILL_GENERATION_CLIENT_PAGE) {
      throw new Error(
        `Generate at most ${MAX_BILL_GENERATION_CLIENT_PAGE} clients per batch`,
      );
    }
    return await generateBillsForPeriodCore(
      ctx,
      args.tenantId,
      args.year,
      args.month,
      args.clientIds,
    );
  },
});

/**
 * Internal helper for the demo action: the first `limit` open bills in the
 * tenant (oldest creation first) so the seeder can attach collections.
 */
export const firstOpenBills = internalQuery({
  args: { tenantId: v.id("tenants"), limit: v.number() },
  handler: async (ctx, args) => {
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", args.tenantId).eq("status", "open"),
      )
      .take(args.limit);
    return bills.map((b) => b._id);
  },
});

/** Internal helper for the demo action: find any open bill in the tenant. */
export const firstOpenBill = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", args.tenantId).eq("status", "open"),
      )
      .first();
    return bills?._id ?? null;
  },
});

/** Public-for-action bill fetch used by the demo action. */
export const firstFreshPeriod = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return null;
    if (!tenantId) return null;
    const now = new Date();
    for (let offset = 0; offset <= 24; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const year = d.getFullYear();
      const month = d.getMonth() + 1;
      const periodHasBills = await Promise.all(
        BILL_STATUSES.map((status) =>
          ctx.db
            .query("bills")
            .withIndex("by_tenant_period_status", (q) =>
              q
                .eq("tenantId", tenantId)
                .eq("year", year)
                .eq("month", month)
                .eq("status", status),
            )
            .first(),
        ),
      );
      if (periodHasBills.every((bill) => bill === null)) {
        return { year, month };
      }
    }
    return null;
  },
});

/**
 * Bill fetch used by the demo action. SECURITY: internal-only — it returns
 * bill fields by raw id with no tenancy check, so it must never be
 * client-callable (ID guard rails live in the tenant-scoped queries below).
 */
export const getPublicForAction = internalQuery({
  args: { billId: v.id("bills") },
  handler: async (ctx, args) => {
    const bill = await ctx.db.get(args.billId);
    if (!bill) throw new Error("Bill not found");
    return {
      _id: bill._id,
      clientId: bill.clientId,
      total: bill.total,
      currency: bill.currency,
    };
  },
});

/**
 * Bills for a print/receipt view: bill + client + tenant name + settings.
 * Accepts 1..20 ids so a settlement batch prints in one go.
 */
export const listForPrint = query({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER && !isStaffRole(user.role)) {
      throw new Error("Forbidden: bills are not available to this role");
    }
    const out = [];
    let remainingPaymentRows = MAX_BALANCE_HISTORY_DOCUMENTS;
    for (const rawId of args.ids.slice(0, 20)) {
      const id = ctx.db.normalizeId("bills", rawId);
      if (!id) continue;
      const bill = await ctx.db.get(id);
      if (!bill) continue;
      const client = await ctx.db.get(bill.clientId);
      if (!client || client.tenantId !== bill.tenantId) continue;
      if (user.role === ROLES.CUSTOMER) {
        if (client.userId !== user._id || client.tenantId !== tenantId)
          continue;
      } else if (!tenantId || bill.tenantId !== tenantId) {
        continue;
      }
      if (
        user.role === ROLES.COLLECTOR &&
        !(await collectorCanAccessClient(ctx, user, tenantId, client._id))
      ) {
        continue;
      }
      const settings = await ctx.db
        .query("settings")
        .withIndex("by_tenant", (q) => q.eq("tenantId", bill.tenantId))
        .unique();
      const receiptPaperSize = normalizeReceiptPaperSize(
        settings?.receiptPaperWidthMm,
        settings?.receiptPaperHeightMm,
      );
      const tenant = await ctx.db.get(bill.tenantId);
      const electricityLines = bill.lines.filter((line) => line.key.startsWith("sw:") || line.key.startsWith("elec:"));
      const internetLines = bill.lines.filter((line) => line.key.startsWith("internet:"));
      const dishLines = bill.lines.filter((line) => line.key.startsWith("tv:"));
      const electricitySwitches = electricityLines.length
        ? await ctx.db.query("switches").withIndex("by_client", (q) => q.eq("clientId", client._id)).take(101)
        : [];
      const internetCables = internetLines.length
        ? await ctx.db.query("internetCables").withIndex("by_client", (q) => q.eq("clientId", client._id)).take(101)
        : [];
      const dishCables = dishLines.length
        ? await ctx.db.query("tvCables").withIndex("by_client", (q) => q.eq("clientId", client._id)).take(101)
        : [];
      if ([electricitySwitches, internetCables, dishCables].some((rows) => rows.length > 100)) {
        throw new Error("Client has too many service assets for one safe statement");
      }
      const switchCodes = new Set(electricityLines.flatMap((line) => line.key.startsWith("sw:") ? [line.key.split(":")[1]] : []));
      const relevantSwitches = electricitySwitches.filter((row) => !switchCodes.size || switchCodes.has(row.code));
      const cableMatches = <T extends { code: string }>(rows: T[], lines: typeof internetLines) => {
        const codes = new Set(lines.map((line) => line.key.slice(line.key.indexOf(":") + 1)));
        return rows.filter((row) => codes.has(row.code));
      };
      const relevantInternet = cableMatches(internetCables, internetLines);
      const relevantDish = cableMatches(dishCables, dishLines);
      if ([...relevantSwitches, ...relevantInternet, ...relevantDish].some((row) => row.tenantId !== bill.tenantId)) {
        throw new Error("Bill/service relationship is inconsistent");
      }
      const readings = electricityLines.length
        ? await ctx.db.query("readings").withIndex("by_client_period", (q) => q.eq("clientId", client._id).eq("year", bill.year).eq("month", bill.month)).take(501)
        : [];
      if (readings.length > 500 || readings.some((row) => row.tenantId !== bill.tenantId)) {
        throw new Error("Client readings exceed the safe statement limit or tenant scope");
      }
      const meters = await Promise.all(relevantSwitches.map(async (networkSwitch) => {
        const cabinet = await ctx.db.get(networkSwitch.cabinetId);
        if (!cabinet || cabinet.tenantId !== bill.tenantId) throw new Error("Bill/switch cabinet relationship is inconsistent");
        const reading = readings.find((row) => row.switchId === networkSwitch._id);
        if (reading && (reading.clientId !== client._id || reading.switchId !== networkSwitch._id)) {
          throw new Error("Bill/reading relationship is inconsistent");
        }
        return {
          number: networkSwitch.code,
          box: [cabinet.name, cabinet.code].filter(Boolean).join(" · "),
          amperage: networkSwitch.type,
          previousValue: reading?.prevValue,
          currentValue: reading?.currValue,
          cabinet,
        };
      }));
      const cableCabinets = await Promise.all([...relevantInternet, ...relevantDish].map(async (asset) => {
          const cabinet = await ctx.db.get(asset.cabinetId);
          if (!cabinet || cabinet.tenantId !== bill.tenantId) throw new Error("Bill/cable cabinet relationship is inconsistent");
          return { cabinet };
        }));
      const serviceAssets = [...meters, ...cableCabinets];
      const zone = [...new Set(serviceAssets.map((asset) => asset.cabinet.zone).filter(Boolean))].join("، ");
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows) {
        throw new Error(
          "Bill payment history exceeds the safe print limit; no statement was generated",
        );
      }
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const paidAmount =
        aggregatePaymentsByBill(payments).get(bill._id)?.paidAmount ?? 0;
      const approvedPayments = payments
        .filter((payment) => payment.status === "approved")
        .sort((a, b) => a.createdAt - b.createdAt);
      const maxStatementPaymentRows = 100;
      const paymentHistory = approvedPayments
        .slice(-maxStatementPaymentRows)
        .map((payment) => {
          const source: "office_adjustment" | "collection" =
            payment.note === OFFICE_ADJUSTMENT_NOTE
              ? "office_adjustment"
              : "collection";
          return {
            createdAt: payment.createdAt,
            amount: payment.amount,
            currency: payment.currency,
            method: payment.method,
            source,
          };
        });
      out.push({
        _id: bill._id,
        year: bill.year,
        month: bill.month,
        number: bill.number,
        currency: bill.currency,
        lines: bill.lines,
        total: bill.total,
        totalUsd: bill.totalUsd,
        usdToLbpRate: bill.usdToLbpRate ?? settings?.usdToLbpRate,
        kwh: bill.kwh,
        status: bill.status,
        dueDate: bill.dueDate,
        paidAmount,
        dueAmount: Math.max(0, bill.total - paidAmount),
        paymentHistory,
        approvedPaymentCount: approvedPayments.length,
        paymentHistoryTruncated:
          approvedPayments.length > paymentHistory.length,
        client: client
          ? {
              name: client.name,
              family: client.family,
              code: client.code,
              address: client.address,
              building: client.building,
              street: client.street,
              balanceDue: client.balanceDue,
            }
          : null,
        tenantName: tenant?.name ?? "Volta",
        businessPhoneNumbers: settings?.businessPhoneNumbers ?? [],
        stationStatus: settings?.stationStatus ?? null,
        displayCurrency: settings?.currency ?? "LBP",
        zone,
        meters: meters.map(({ number, box, amperage, previousValue, currentValue }) => ({ number, box, amperage, previousValue, currentValue })),
        createdAt: bill.createdAt,
        receiptPaperWidthMm: receiptPaperSize.widthMm,
        receiptPaperHeightMm: receiptPaperSize.heightMm,
      });
    }
    return out.sort((a, b) => a.year - b.year || a.month - b.month);
  },
});

/**
 * Office settlement: mark every unpaid bill of the client up to (and
 * including) the given bill as paid in one step. Creates one approved
 * payment per bill (cash), flips bills to paid, adjusts the client's
 * balanceDue, and returns the settled bills for receipt printing.
 */
export const settlePrevious = aggregateMutation({
  args: { billId: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // tenant admin / platform admin only
    const bill = await ctx.db.get(args.billId);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    await requireActiveBillClient(ctx, bill);

    const MAX_SETTLEMENT_BILLS = 1_000;
    const all = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", bill.clientId))
      .take(MAX_SETTLEMENT_BILLS + 1);
    if (all.length > MAX_SETTLEMENT_BILLS) {
      throw new Error(
        "This client's bill history exceeds the safe one-operation limit for office settlement",
      );
    }
    const historyReadBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS - all.length,
    };
    const now = Date.now();

    // Unpaid bills oldest → newest, up to and including the selected one.
    const targets = [];
    for (const b of all) {
      if (b.tenantId !== bill.tenantId) continue;
      if (b.status === "void") continue;
      // Future-period bills are outside this settlement operation. Exclude
      // them before reading payment state so unrelated pending collections
      // cannot block settlement of the selected and prior periods.
      if (b.year > bill.year || (b.year === bill.year && b.month > bill.month))
        continue;
      const paymentRows = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", b._id))
        .take(historyReadBudget.remaining + 1);
      if (paymentRows.length > historyReadBudget.remaining) {
        throw new Error(
          "This client's bill/payment history exceeds the safe office settlement read budget",
        );
      }
      historyReadBudget.remaining -= paymentRows.length;
      const payments = paymentRows;
      assertBillPaymentLinks(b, payments);
      if (payments.some((p) => p.status === "pending")) {
        throw new Error(
          "Resolve pending collections before settling this bill period",
        );
      }
      const paid =
        aggregatePaymentsByBill(payments).get(b._id)?.paidAmount ?? 0;
      if (paid >= b.total) continue; // already settled
      targets.push({ bill: b, paid, due: b.total - paid });
    }
    targets.sort(
      (a, b) => a.bill.year - b.bill.year || a.bill.month - b.bill.month,
    );

    if (targets.length === 0)
      throw new Error("Nothing to settle — this bill is already paid");

    const client = await ctx.db.get(bill.clientId);
    const settled: {
      billId: Id<"bills">;
      year: number;
      month: number;
      total: number;
      currency: string;
      lines: Doc<"bills">["lines"];
      kwh?: number;
    }[] = [];

    for (const { bill: b, paid, due } of targets) {
      if (b.status === "paid") continue;
      if (b.status !== "open" && b.status !== "partial") continue;

      // Remainder payment (if partial approvals existed, `due` covers it).
      if (due > 0) {
        await ctx.db.insert("payments", {
          tenantId: b.tenantId,
          billId: b._id,
          clientId: b.clientId,
          amount: due,
          currency: b.currency,
          method: "cash",
          note: OFFICE_SETTLEMENT_NOTE,
          status: "approved",
          collectedBy: user._id,
          reviewedBy: user._id,
          reviewedAt: now,
          createdAt: now,
        });
      }
      await ctx.db.patch(b._id, { status: "paid", updatedAt: now });
      await logEvent(
        ctx,
        b.tenantId,
        "bill.settled",
        "bills",
        b._id,
        b.clientId,
        `Settled at office: ${(b.total / 100).toFixed(2)} ${b.currency}`,
        user._id,
      );
      settled.push({
        billId: b._id,
        year: b.year,
        month: b.month,
        total: b.total,
        currency: b.currency,
        lines: b.lines,
        kwh: b.kwh,
      });
      void paid;
    }

    if (client && settled.length > 0) {
      await recalculateClientBalanceWithBudget(
        ctx,
        bill.tenantId,
        bill.clientId,
        historyReadBudget,
      );
    }

    return { settled, count: settled.length };
  },
});

export const voidBill = aggregateMutation({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // admin-only
    const bill = await ctx.db.get(args.id);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    await requireActiveBillClient(ctx, bill);

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", args.id))
      .take(1);
    if (payments.length > 0) {
      throw new Error("Cannot void a bill with recorded collections");
    }

    if (bill.status === "void") return;
    await ctx.db.patch(args.id, { status: "void", updatedAt: Date.now() });
    await recalcClientBalance(ctx, bill.tenantId, bill.clientId);
    await logEvent(
      ctx,
      bill.tenantId,
      "bill.voided",
      "bills",
      args.id,
      bill.clientId,
      `Bill voided`,
      user._id,
    );
  },
});

/**
 * Permanently delete a single bill. Only allowed when the bill has NO
 * payments at all — money movements must stay in the audit trail, so anything
 * collected must be voided (or overridden) instead of deleted.
 * Tenant admins can delete their tenants' bills; platform admins too.
 * The client's balanceDue is recalculated afterwards.
 */
export const deleteBill = aggregateMutation({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // tenant admin / platform admin only
    const bill = await ctx.db.get(args.id);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    await requireActiveBillClient(ctx, bill);

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", args.id))
      .take(1);
    if (payments.length > 0) {
      throw new Error(
        "This bill has payments recorded — void it instead so the collection history stays auditable",
      );
    }

    await ctx.db.delete(args.id);
    await recalcClientBalance(ctx, bill.tenantId, bill.clientId);
    await logEvent(
      ctx,
      bill.tenantId,
      "bill.deleted",
      "bills",
      bill._id,
      bill.clientId,
      `Bill for ${bill.month}/${bill.year} deleted: ${(bill.total / 100).toFixed(2)} ${bill.currency}`,
      user._id,
    );
  },
});

/**
 * Void every voidable bill of a period (admin bulk action, replaces the old
 * "Regenerate month": the same void pass now runs standalone and the user
 * regenerates with the normal Generate bills button afterwards).
 *
 * Rules that keep money safe (mirror voidBill):
 * - Only live (open/partial) bills are considered — paid and already-void
 *   bills are never touched.
 * - Bills with ANY payment record (approved OR pending) are KEPT — money has
 *   moved or is reserved on them, and the audit trail must stay attached to
 *   a live bill. The caller learns how many via `skippedWithPayments`.
 * - Affected client balances are recomputed from authoritative bill/payment
 *   history in the same transaction; stale cached values are never used.
 *
 * Read budget: Convex caps a transaction at 4096 reads, so one call pages
 * through at most `maxBills` (default 25, hard cap 50) bills of ONE status
 * via a native index cursor (`cursor`), then reports `nextCursor` + `more`;
 * the caller loops until done. The status pass runs before the cursor so a
 * voided bill (which leaves its status index) never breaks pagination.
 */
export const voidAllForPeriod = aggregateMutation({
  args: {
    year: v.number(),
    month: v.number(),
    maxBills: v.optional(v.number()),
    /** pagination cursor within the current status pass (empty = start) */
    cursor: v.optional(v.string()),
    /** which live status this pass processes; defaults to "open" */
    pass: v.optional(v.union(v.literal("open"), v.literal("partial"))),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // tenant admin / platform admin only
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    requireBillingPeriod(args.year, args.month);
    if (
      args.maxBills !== undefined &&
      (!Number.isSafeInteger(args.maxBills) || args.maxBills < 1)
    ) {
      throw new Error("Invalid bulk void page size");
    }

    const cap = Math.min(Math.max(args.maxBills ?? 25, 1), 50);
    const now = Date.now();
    const pass = args.pass ?? "open";
    const page = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q
          .eq("tenantId", tenantId)
          .eq("year", args.year)
          .eq("month", args.month)
          .eq("status", pass),
      )
      .paginate({ numItems: cap, cursor: args.cursor ?? null });
    const candidates = page.page;

    const affectedClients = new Set<Id<"clients">>();
    let voided = 0;
    let skippedWithPayments = 0;
    let skippedArchivedClients = 0;
    for (const b of candidates) {
      const client = await ctx.db.get(b.clientId);
      if (!client || client.tenantId !== tenantId) {
        throw new Error("Bill/client relationship is inconsistent");
      }
      if (client.status === "archived") {
        skippedArchivedClients++;
        continue;
      }
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", b._id))
        .take(1);
      if (payments.length > 0) {
        // Approved OR pending — money moved or is reserved. Keep the bill.
        skippedWithPayments++;
        continue;
      }
      await ctx.db.patch(b._id, { status: "void", updatedAt: now });
      await logEvent(
        ctx,
        b.tenantId,
        "bill.voided",
        "bills",
        b._id,
        b.clientId,
        `Bill voided (bulk void all for ${args.month}/${args.year})`,
        user._id,
      );
      voided++;
      affectedClients.add(b.clientId);
    }

    // Shared budget across all affected clients. If any history cannot be
    // verified within it, Convex rolls back the whole page of voids/events.
    const historyReadBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    for (const clientId of affectedClients) {
      await recalculateClientBalanceWithBudget(
        ctx,
        tenantId,
        clientId,
        historyReadBudget,
      );
    }

    // Cursor continuation within this pass, then flip to the other status.
    let more = !page.isDone;
    let nextCursor = page.continueCursor;
    let nextPass = pass;
    if (!more) {
      if (pass === "open") {
        nextPass = "partial";
        nextCursor = ""; // restart cursoring for the partial pass
        const peek = await ctx.db
          .query("bills")
          .withIndex("by_tenant_period_status", (q) =>
            q
              .eq("tenantId", tenantId)
              .eq("year", args.year)
              .eq("month", args.month)
              .eq("status", "partial"),
          )
          .take(1);
        more = peek.length > 0;
      } else {
        nextPass = "partial";
        nextCursor = "";
      }
    }

    return {
      voided,
      skippedWithPayments,
      skippedArchivedClients,
      more,
      nextCursor: more ? nextCursor : null,
      nextPass: more ? nextPass : null,
    };
  },
});

/**
 * Admin manual status override: mark a bill paid or partially paid.
 *
 * Edge cases handled:
 * - Marking PAID with outstanding pending collections → those are REJECTED
 *   first (an office override supersedes collector-submitted amounts).
 * - Marking PARTIAL: `collected` must be ≥ approved-so-far and < total. The
 *   gap between approved and `collected` is inserted as one approved "Office
 *   adjustment" payment; any pending payments above `collected` are rejected.
 * - Restoring to OPEN (undo): approved office-adjustment payments created by
 *   this override are removed and client balance re-accurated.
 * - balanceDue is always recomputed from the client's non-void open/partial
 *   bills instead of incrementally patched, so it can never drift.
 * - All actions are audit-logged.
 */
export const overrideStatus = aggregateMutation({
  args: {
    id: v.id("bills"),
    status: v.union(v.literal("open"), v.literal("paid"), v.literal("partial")),
    /** required when status=partial: total collected so far, in cents */
    collected: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user); // admins only
    const bill = await ctx.db.get(args.id);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    await requireActiveBillClient(ctx, bill);
    if (bill.status === "void") throw new Error("Cannot change a voided bill");
    if (!Number.isSafeInteger(bill.total) || bill.total <= 0) {
      throw new Error("Bill total must be positive safe integer cents");
    }
    if (args.note && args.note.length > LIMITS.shortText) {
      throw new Error("Override note is too long");
    }
    if (args.status === "partial") {
      if (
        args.collected === undefined ||
        !Number.isSafeInteger(args.collected) ||
        args.collected <= 0
      ) {
        throw new Error(
          "Collected amount must be a positive safe integer of cents",
        );
      }
      if (args.collected >= bill.total) {
        throw new Error(
          `Collected (${(args.collected / 100).toFixed(2)}) must be less than the bill total (${(bill.total / 100).toFixed(2)}) — use "paid" instead`,
        );
      }
    }

    const now = Date.now();
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", args.id))
      .take(MAX_BILL_OVERRIDE_PAYMENT_ROWS + 1);
    if (payments.length > MAX_BILL_OVERRIDE_PAYMENT_ROWS) {
      throw new Error(
        "This bill's payment history exceeds the safe one-operation status-override limit",
      );
    }
    if (
      payments.some(
        (p) =>
          p.tenantId !== bill.tenantId ||
          p.clientId !== bill.clientId ||
          p.currency !== bill.currency ||
          !Number.isSafeInteger(p.amount) ||
          p.amount <= 0,
      )
    ) {
      throw new Error("Payment, bill, and client relationship is inconsistent");
    }
    const adjustmentPayments = payments.filter(
      (p) => p.status === "approved" && p.note === OFFICE_ADJUSTMENT_NOTE,
    );

    // ── Undo: back to open ────────────────────────────────────────────────
    if (args.status === "open") {
      // Remove adjustment payments this override machinery created.
      for (const p of adjustmentPayments) {
        await ctx.db.patch(p._id, {
          status: "rejected",
          reviewedBy: user._id,
          reviewedAt: now,
        });
      }
      await ctx.db.patch(args.id, { status: "open", updatedAt: now });
      await recalcClientBalance(ctx, bill.tenantId, bill.clientId);
      await logEvent(
        ctx,
        bill.tenantId,
        "bill.status_override",
        "bills",
        args.id,
        bill.clientId,
        `Status set back to OPEN by office${args.note ? `: ${args.note}` : ""}`,
        user._id,
      );
      return { status: "open" };
    }

    const targetCollected =
      args.status === "paid" ? bill.total : args.collected;
    if (targetCollected === undefined) {
      throw new Error(
        "Collected amount is required for a partial status override",
      );
    }
    const realApproved = payments.filter(
      (p) => p.status === "approved" && p.note !== OFFICE_ADJUSTMENT_NOTE,
    );
    const realApprovedAmount = realApproved.reduce(
      (sum, p) => sum + p.amount,
      0,
    );
    if (
      !Number.isSafeInteger(realApprovedAmount) ||
      realApprovedAmount > targetCollected
    ) {
      throw new Error("Cannot set collected below existing approved payments");
    }

    // ── Reconcile payments so approved == target exactly ───────────────
    // Pure planner in ./overrideReconcile: real collections are never
    // touched; pendings that fit are approved / overshooters rejected;
    // the Office-adjustment inventory is adjusted (reject / trim / insert)
    // to cover only the REMAINING gap — never the full total again.
    const plan = reconcileOverridePayments({
      target: targetCollected,
      realApproved: realApproved.map((p) => ({ id: p._id, amount: p.amount })),
      // Newest first so excess removal trims the most recent adjustments.
      adjustments: adjustmentPayments
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((p) => ({ id: p._id, amount: p.amount })),
      // Oldest first so earliest pendings win when over-subscribed.
      pendings: payments
        .filter((p) => p.status === "pending")
        .slice()
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((p) => ({ id: p._id, amount: p.amount })),
    });

    for (const id of plan.approveIds) {
      await ctx.db.patch(id, {
        status: "approved",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      await logEvent(
        ctx,
        bill.tenantId,
        "payment.approved",
        "payments",
        id,
        bill.clientId,
        `Approved by status override`,
        user._id,
      );
    }
    for (const id of plan.rejectIds) {
      await ctx.db.patch(id, {
        status: "rejected",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      await logEvent(
        ctx,
        bill.tenantId,
        "payment.rejected",
        "payments",
        id,
        bill.clientId,
        `Auto-rejected by status override`,
        user._id,
      );
    }
    for (const t of plan.trim) {
      await ctx.db.patch(t.id, { amount: t.newAmount });
      await logEvent(
        ctx,
        bill.tenantId,
        "payment.adjusted",
        "payments",
        t.id,
        bill.clientId,
        `Office adjustment trimmed to ${(t.newAmount / 100).toFixed(2)} ${bill.currency} by status override`,
        user._id,
      );
    }
    if (plan.insertAdjustment > 0) {
      await ctx.db.insert("payments", {
        tenantId: bill.tenantId,
        billId: bill._id,
        clientId: bill.clientId,
        amount: plan.insertAdjustment,
        currency: bill.currency,
        method: "cash",
        note: OFFICE_ADJUSTMENT_NOTE,
        status: "approved",
        collectedBy: user._id,
        reviewedBy: user._id,
        reviewedAt: now,
        createdAt: now,
      });
    }

    await ctx.db.patch(args.id, { status: args.status, updatedAt: now });
    await recalcClientBalance(ctx, bill.tenantId, bill.clientId);
    await logEvent(
      ctx,
      bill.tenantId,
      "bill.status_override",
      "bills",
      args.id,
      bill.clientId,
      args.status === "paid"
        ? `Marked PAID by office${args.note ? `: ${args.note}` : ""}`
        : `Marked PARTIALLY PAID by office: ${(targetCollected / 100).toFixed(2)} of ${(bill.total / 100).toFixed(2)} ${bill.currency}`,
      user._id,
    );
    return { status: args.status, collected: targetCollected };
  },
});

/** Recompute a client's balanceDue from their live (non-void) bills. */
async function recalcClientBalance(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
) {
  await recalculateClientBalance(ctx, tenantId, clientId);
}

// ── Analytics ────────────────────────────────────────────────────────────────

const MAX_OVERDUE_BILLS_PER_STATUS = 500;
const MAX_OVERDUE_PAYMENT_ROWS = 3_000;
const OVERDUE_PAYMENT_READ_BATCH_SIZE = 4;

type OverdueAgeingResult =
  | {
      available: true;
      count: number;
      currencies: Array<{
        currency: string;
        count: number;
        amount: number;
        buckets: ReturnType<typeof summarizeOverdueAgeing>["buckets"];
      }>;
    }
  | { available: false; count: 0; currencies: []; reason: "rollup_required" };

async function summarizeTenantOverdueAgeing(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  now: number,
): Promise<OverdueAgeingResult> {
  if (await overdueRollupReady(ctx)) {
    const currencies = await queryTenantOverdueRollup(ctx, tenantId, now);
    const count = currencies.reduce((sum, currency) => sum + currency.count, 0);
    if (!Number.isSafeInteger(count)) {
      throw new Error("Overdue aggregate count exceeds the safe integer range");
    }
    return { available: true, count, currencies };
  }

  const [open, partial] = await Promise.all([
    ctx.db
      .query("bills")
      .withIndex("by_tenant_status_due", (q) =>
        q.eq("tenantId", tenantId).eq("status", "open").lt("dueDate", now),
      )
      .take(MAX_OVERDUE_BILLS_PER_STATUS + 1),
    ctx.db
      .query("bills")
      .withIndex("by_tenant_status_due", (q) =>
        q.eq("tenantId", tenantId).eq("status", "partial").lt("dueDate", now),
      )
      .take(MAX_OVERDUE_BILLS_PER_STATUS + 1),
  ]);
  if (
    open.length > MAX_OVERDUE_BILLS_PER_STATUS ||
    partial.length > MAX_OVERDUE_BILLS_PER_STATUS
  ) {
    return {
      available: false,
      count: 0,
      currencies: [],
      reason: "rollup_required",
    };
  }

  const candidates = [...open, ...partial].filter(
    (bill) => bill.tenantId === tenantId,
  );
  if (candidates.length === 0)
    return { available: true, count: 0, currencies: [] };

  // Read only payments related to the overdue candidates. Tenant-wide payment
  // history is unrelated to this report and previously caused false
  // unavailability for otherwise small overdue sets.
  const relatedPayments: Doc<"payments">[] = [];
  // Keep the linked payment reads parallel but bounded. At most four queries
  // each read `remaining + 1`, so even the first overflow batch is bounded to
  // 12,004 payment rows (plus the separately capped overdue bill candidates).
  const paymentReads = candidates.flatMap((bill) =>
    (["approved", "pending"] as const).map((status) => ({ bill, status })),
  );
  for (
    let offset = 0;
    offset < paymentReads.length;
    offset += OVERDUE_PAYMENT_READ_BATCH_SIZE
  ) {
    const batch = paymentReads.slice(
      offset,
      offset + OVERDUE_PAYMENT_READ_BATCH_SIZE,
    );
    const remainingRows = MAX_OVERDUE_PAYMENT_ROWS - relatedPayments.length;
    const paymentRows = await Promise.all(
      batch.map(({ bill, status }) =>
        ctx.db
          .query("payments")
          .withIndex("by_bill_status", (q) =>
            q.eq("billId", bill._id).eq("status", status),
          )
          .take(remainingRows + 1),
      ),
    );
    for (const [index, { bill }] of batch.entries()) {
      const payments = paymentRows[index]!;
      const remaining = MAX_OVERDUE_PAYMENT_ROWS - relatedPayments.length;
      if (payments.length > remaining) {
        return {
          available: false,
          count: 0,
          currencies: [],
          reason: "rollup_required",
        };
      }
      assertBillPaymentLinks(bill, payments);
      relatedPayments.push(...payments);
    }
  }
  const byBill = aggregatePaymentsByBill(relatedPayments);
  const currencies = (["USD", "LBP"] as const).flatMap((currency) => {
    const ageingInput = candidates
      .filter((bill) => bill.currency === currency)
      .map((bill) => {
        const agg = byBill.get(bill._id);
        return {
          status: bill.status,
          total: bill.total,
          dueDate: bill.dueDate,
          paidAmount: agg?.paidAmount ?? 0,
          pendingAmount: agg?.pendingAmount ?? 0,
        };
      });
    const summary = summarizeOverdueAgeing(ageingInput, now);
    return summary.count > 0 ? [{ currency, ...summary }] : [];
  });
  return {
    available: true,
    count: currencies.reduce((count, entry) => count + entry.count, 0),
    currencies,
  };
}

/**
 * Overdue snapshot for the Bills screen header: how many open/partial bills
 * have passed their due date, with amounts grouped by original currency.
 */
export const overdueSummary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;
    return summarizeTenantOverdueAgeing(ctx, tenantId, Date.now());
  },
});

/**
 * Overdue ageing report (7/30/60+ day buckets) over every live bill of the
 * tenant. Bill and payment history reads have explicit shared bounds. Linked
 * payment reads run in small concurrent batches to avoid a serial N+1 latency
 * spike. If the source cannot be fully verified within those bounds, return
 * unavailable instead of a partial receivables summary.
 */
export const overdueAgeingSummary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;
    return summarizeTenantOverdueAgeing(ctx, tenantId, Date.now());
  },
});

/**
 * Dashboard analytics for the staff overview page.
 * Sums are integer cents; customers are denied (staff-only data). Per-bill
 * payment reads are issued in small bounded batches to avoid serial N+1
 * latency while preserving the shared history-read ceiling.
 */
export const analytics = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;

    const now = new Date();
    const cur = { y: now.getFullYear(), m: now.getMonth() + 1 };
    const periods: Array<{ y: number; m: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(cur.y, cur.m - 1 - i, 1);
      periods.push({ y: d.getFullYear(), m: d.getMonth() + 1 });
    }

    if (await periodAnalyticsRollupReady(ctx)) {
      const snapshot = await queryTenantPeriodAnalytics(
        ctx,
        tenantId,
        periods.map(({ y, m }) => ({ year: y, month: m })),
      );
      const activeStatuses = ["open", "partial", "paid"] as const;
      const statusIndex = new Map(
        activeStatuses.map((status, index) => [status, index]),
      );
      const periodCurrencies = new Set<string>();
      for (
        let periodIndex = 0;
        periodIndex < periods.length;
        periodIndex += 1
      ) {
        for (
          let currencyIdx = 0;
          currencyIdx < snapshot.currencies.length;
          currencyIdx += 1
        ) {
          const base =
            (periodIndex * snapshot.currencies.length + currencyIdx) *
            activeStatuses.length;
          if (
            activeStatuses.some(
              (_, statusIdx) => snapshot.billCounts[base + statusIdx]! > 0,
            )
          ) {
            periodCurrencies.add(snapshot.currencies[currencyIdx]!);
          }
        }
      }
      if (periodCurrencies.size > 1)
        return {
          available: false as const,
          reason: "mixed_currencies" as const,
        };

      const trend = periods.map((period, periodIndex) => {
        let billed = 0;
        let collected = 0;
        let billCount = 0;
        for (
          let currencyIdx = 0;
          currencyIdx < snapshot.currencies.length;
          currencyIdx += 1
        ) {
          const base =
            (periodIndex * snapshot.currencies.length + currencyIdx) *
            activeStatuses.length;
          let periodBilled = 0;
          let periodCollected = 0;
          for (
            let statusIdx = 0;
            statusIdx < activeStatuses.length;
            statusIdx += 1
          ) {
            const amount = snapshot.billSums[base + statusIdx]!;
            const count = snapshot.billCounts[base + statusIdx]!;
            if (
              !Number.isSafeInteger(amount) ||
              amount < 0 ||
              !Number.isSafeInteger(count) ||
              count < 0
            ) {
              return null;
            }
            periodBilled += amount;
            billCount += count;
          }
          const paymentBase =
            (periodIndex * snapshot.currencies.length + currencyIdx) * 2;
          periodCollected =
            snapshot.paymentSums[paymentBase]! +
            snapshot.paymentSums[paymentBase + 1]!;
          if (
            !Number.isSafeInteger(periodCollected) ||
            periodCollected < 0 ||
            !Number.isSafeInteger(periodBilled) ||
            periodCollected > periodBilled
          )
            return null;
          billed += periodBilled;
          collected += periodCollected;
        }
        if (
          !Number.isSafeInteger(billed) ||
          !Number.isSafeInteger(collected) ||
          !Number.isSafeInteger(billCount)
        ) {
          return null;
        }
        return {
          key: `${period.y}-${String(period.m).padStart(2, "0")}`,
          label: `${period.m}/${String(period.y).slice(2)}`,
          billed,
          collected,
          outstanding: Math.max(0, billed - collected),
          billCount,
        };
      });
      const validTrend = trend.filter(
        (row): row is NonNullable<typeof row> => row !== null,
      );
      if (validTrend.length !== periods.length) {
        return {
          available: false as const,
          reason: "invalid_financial_data" as const,
        };
      }

      const currentPeriodIndex = periods.findIndex(
        (period) => period.y === cur.y && period.m === cur.m,
      );
      const currentCurrencyIndex = snapshot.currencies.findIndex((currency) =>
        periodCurrencies.has(currency),
      );
      const currentBillBase =
        (currentPeriodIndex * snapshot.currencies.length +
          Math.max(currentCurrencyIndex, 0)) *
        activeStatuses.length;
      const currentPaymentBase =
        (currentPeriodIndex * snapshot.currencies.length +
          Math.max(currentCurrencyIndex, 0)) *
        2;
      const outcome = {
        open:
          snapshot.billCounts[currentBillBase + statusIndex.get("open")!] ?? 0,
        partial:
          snapshot.billCounts[currentBillBase + statusIndex.get("partial")!] ??
          0,
        paid:
          snapshot.billCounts[currentBillBase + statusIndex.get("paid")!] ?? 0,
      };
      const methodTotals = {
        cash: snapshot.paymentSums[currentPaymentBase] ?? 0,
        transfer: snapshot.paymentSums[currentPaymentBase + 1] ?? 0,
      };
      if (
        Object.values(methodTotals).some(
          (amount) => !Number.isSafeInteger(amount) || amount < 0,
        )
      ) {
        return {
          available: false as const,
          reason: "invalid_financial_data" as const,
        };
      }
      return {
        available: true as const,
        currency: periodCurrencies.values().next().value,
        trend: validTrend,
        methodTotals,
        outcome: {
          ...outcome,
          total: outcome.open + outcome.partial + outcome.paid,
        },
      };
    }

    // Keep the complete snapshot within Convex's transaction read budget.
    // These values are exact only when every source row is available; never
    // expose partial chart totals when a tenant exceeds either bound.
    const MAX_ANALYTICS_BILLS_PER_PERIOD = 250;
    const MAX_ANALYTICS_RELATED_APPROVED_PAYMENTS = 1_500;
    const unavailable = (
      reason: "history_limit" | "mixed_currencies" | "invalid_financial_data",
    ) => ({
      available: false as const,
      reason,
    });
    const trend = [] as Array<{
      key: string;
      label: string;
      billed: number;
      collected: number;
      outstanding: number;
      billCount: number;
    }>;
    const windowBills: Array<{ y: number; m: number; active: Doc<"bills">[] }> =
      [];
    const billById = new Map<Id<"bills">, Doc<"bills">>();
    for (const p of periods) {
      const bills = await ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q) =>
          q.eq("tenantId", tenantId).eq("year", p.y).eq("month", p.m),
        )
        .take(MAX_ANALYTICS_BILLS_PER_PERIOD + 1);
      if (bills.length > MAX_ANALYTICS_BILLS_PER_PERIOD)
        return unavailable("history_limit");
      const active = bills.filter((b) => b.status !== "void");
      if (
        active.some(
          (bill) => !Number.isSafeInteger(bill.total) || bill.total < 0,
        )
      ) {
        return unavailable("invalid_financial_data");
      }
      for (const b of active) billById.set(b._id, b);
      windowBills.push({ y: p.y, m: p.m, active });
    }
    const currencies = new Set(
      [...billById.values()].map((bill) => bill.currency),
    );
    if (currencies.size > 1) return unavailable("mixed_currencies");

    const paidByBill = new Map<Id<"bills">, number>();
    const methodTotals = { cash: 0, transfer: 0 };
    const current = windowBills.find((w) => w.y === cur.y && w.m === cur.m);
    const currentIds = new Set((current?.active ?? []).map((b) => b._id));
    let relatedApprovedPaymentCount = 0;
    const billsForPayments = [...billById.values()];
    for (
      let offset = 0;
      offset < billsForPayments.length;
      offset += ANALYTICS_PAYMENT_READ_BATCH_SIZE
    ) {
      const batch = billsForPayments.slice(
        offset,
        offset + ANALYTICS_PAYMENT_READ_BATCH_SIZE,
      );
      // The same remaining+1 limit is applied to each read. With a batch size
      // of four, even the first over-budget batch stays below Convex's read
      // ceiling; successful results still share the exact existing global cap.
      const remaining =
        MAX_ANALYTICS_RELATED_APPROVED_PAYMENTS - relatedApprovedPaymentCount;
      const paymentRows = await Promise.all(
        batch.map((bill) =>
          ctx.db
            .query("payments")
            .withIndex("by_bill_status", (q) =>
              q.eq("billId", bill._id).eq("status", "approved"),
            )
            .take(remaining + 1),
        ),
      );
      for (const [index, bill] of batch.entries()) {
        const approved = paymentRows[index]!;
        if (approved.length > remaining) return unavailable("history_limit");
        if (
          approved.some(
            (payment) =>
              payment.tenantId !== bill.tenantId ||
              payment.clientId !== bill.clientId ||
              payment.currency !== bill.currency ||
              !Number.isSafeInteger(payment.amount) ||
              payment.amount <= 0,
          )
        )
          return unavailable("invalid_financial_data");
        relatedApprovedPaymentCount += approved.length;
        const paid = approved.reduce((sum, payment) => sum + payment.amount, 0);
        if (!Number.isSafeInteger(paid) || paid > bill.total) {
          return unavailable("invalid_financial_data");
        }
        paidByBill.set(bill._id, paid);
        // Method split covers only the current period's bills (as before).
        if (currentIds.has(bill._id)) {
          for (const payment of approved) {
            methodTotals[payment.method] += payment.amount;
            if (!Number.isSafeInteger(methodTotals[payment.method]))
              return unavailable("invalid_financial_data");
          }
        }
      }
    }

    for (const w of windowBills) {
      let billed = 0;
      let collected = 0;
      for (const b of w.active) {
        billed += b.total;
        collected += paidByBill.get(b._id) ?? 0;
      }
      if (!Number.isSafeInteger(billed) || !Number.isSafeInteger(collected)) {
        return unavailable("invalid_financial_data");
      }
      trend.push({
        key: `${w.y}-${String(w.m).padStart(2, "0")}`,
        label: `${w.m}/${String(w.y).slice(2)}`,
        billed,
        collected,
        outstanding: Math.max(0, billed - collected),
        billCount: w.active.length,
      });
    }

    // Outcomes of this period's bills (collection-health snapshot).
    // Reuses `current.active` from the window scan above — re-querying the
    // month would double the biggest read chunk and blow the 16MB byte
    // budget on large tenants (observed in production data).
    const active = current?.active ?? [];
    const outcome = {
      paid: active.filter((b) => b.status === "paid").length,
      partial: active.filter((b) => b.status === "partial").length,
      open: active.filter((b) => b.status === "open").length,
      total: active.length,
    };

    return {
      available: true as const,
      currency: currencies.values().next().value,
      trend,
      methodTotals,
      outcome,
    };
  },
});

type AnalyticsPageRow =
  | {
      kind: "bill";
      year: number;
      month: number;
      currency: "USD" | "LBP";
      total: number;
      collected: number;
      cash: number;
      transfer: number;
      status: Doc<"bills">["status"];
    }
  | { kind: "unavailable"; reason: "history_limit" | "invalid_financial_data" };

/**
 * Cursor-paginated, compact source rows for the staff Overview charts.
 * Every request is independently bounded; callers must not display chart
 * totals until all pages are loaded. Payment enrichment uses small bounded
 * batches of indexed reads rather than serial N+1 calls. This avoids treating
 * a tenant-wide six-month scan as one oversized Convex transaction.
 */
export const analyticsPage = query({
  args: {
    year: v.number(),
    month: v.number(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    const empty = {
      page: [] as AnalyticsPageRow[],
      isDone: true,
      continueCursor: "",
    };
    if (!tenantId || user.role === ROLES.CUSTOMER) return empty;
    if (
      !Number.isInteger(args.year) ||
      args.year < 1900 ||
      args.year > 9999 ||
      !Number.isInteger(args.month) ||
      args.month < 1 ||
      args.month > 12
    ) {
      throw new Error("Invalid analytics period");
    }

    const start = new Date(args.year, args.month - 1 - 5, 1);
    const startYear = start.getFullYear();
    const startPeriod = startYear * 12 + start.getMonth() + 1;
    const endPeriod = args.year * 12 + args.month;
    const pageSize = Math.min(Math.max(1, args.paginationOpts.numItems), 50);
    const billPage = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q
          .eq("tenantId", tenantId)
          .gte("year", startYear)
          .lte("year", args.year),
      )
      .order("asc")
      .paginate({ ...args.paginationOpts, numItems: pageSize });

    // Limit payment enrichment per request while allowing the overall chart
    // window to exceed the previous fixed 1,500-row lifetime cap.
    let paymentBudget = 1_500;
    const page: AnalyticsPageRow[] = [];
    const relevantBills = billPage.page.filter((bill) => {
      const period = bill.year * 12 + bill.month;
      return (
        period >= startPeriod && period <= endPeriod && bill.status !== "void"
      );
    });
    for (const bill of relevantBills) {
      if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
        page.push({ kind: "unavailable", reason: "invalid_financial_data" });
        return { page, isDone: true, continueCursor: billPage.continueCursor };
      }
    }
    for (
      let offset = 0;
      offset < relevantBills.length;
      offset += ANALYTICS_PAYMENT_READ_BATCH_SIZE
    ) {
      const batch = relevantBills.slice(
        offset,
        offset + ANALYTICS_PAYMENT_READ_BATCH_SIZE,
      );
      const paymentsByBill = await Promise.all(
        batch.map((bill) =>
          ctx.db
            .query("payments")
            .withIndex("by_bill_status", (q) =>
              q.eq("billId", bill._id).eq("status", "approved"),
            )
            .take(paymentBudget + 1),
        ),
      );
      for (const [index, bill] of batch.entries()) {
        const payments = paymentsByBill[index]!;
        if (payments.length > paymentBudget) {
          page.push({ kind: "unavailable", reason: "history_limit" });
          return {
            page,
            isDone: true,
            continueCursor: billPage.continueCursor,
          };
        }
        paymentBudget -= payments.length;
        if (
          payments.some(
            (payment) =>
              payment.tenantId !== bill.tenantId ||
              payment.clientId !== bill.clientId ||
              payment.currency !== bill.currency ||
              !Number.isSafeInteger(payment.amount) ||
              payment.amount <= 0,
          )
        ) {
          page.push({ kind: "unavailable", reason: "invalid_financial_data" });
          return {
            page,
            isDone: true,
            continueCursor: billPage.continueCursor,
          };
        }
        const collected = payments.reduce(
          (sum, payment) => sum + payment.amount,
          0,
        );
        if (!Number.isSafeInteger(collected) || collected > bill.total) {
          page.push({ kind: "unavailable", reason: "invalid_financial_data" });
          return {
            page,
            isDone: true,
            continueCursor: billPage.continueCursor,
          };
        }
        const currentPeriod =
          bill.year === args.year && bill.month === args.month;
        page.push({
          kind: "bill",
          year: bill.year,
          month: bill.month,
          currency: bill.currency,
          total: bill.total,
          collected,
          cash: currentPeriod
            ? payments
                .filter((payment) => payment.method === "cash")
                .reduce((sum, payment) => sum + payment.amount, 0)
            : 0,
          transfer: currentPeriod
            ? payments
                .filter((payment) => payment.method === "transfer")
                .reduce((sum, payment) => sum + payment.amount, 0)
            : 0,
          status: bill.status,
        });
      }
    }
    return {
      page,
      isDone: billPage.isDone,
      continueCursor: billPage.continueCursor,
    };
  },
});

/**
 * Expenses by category for the Overview chart (top 6, USD only).
 * Split from `analytics` so each function stays well under the per-function
 * byte-read limit on large tenants; the chart also updates independently.
 */
export const expensesByCategory = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) {
      return { available: true as const, categories: [] };
    }
    canManageExpenses(user);

    if (await expenseAnalyticsRollupReady(ctx)) {
      const MAX_EXPENSE_CATEGORIES = 500;
      const categories = await ctx.db
        .query("expenseCategories")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
        .take(MAX_EXPENSE_CATEGORIES + 1);
      if (categories.length > MAX_EXPENSE_CATEGORIES) {
        return {
          available: false as const,
          reason: "category_limit" as const,
          categories: [],
        };
      }
      const totals = await queryTenantExpenseCategorySums(
        ctx,
        tenantId,
        categories,
      );
      if (!totals) {
        return {
          available: false as const,
          reason: "invalid_data" as const,
          categories: [],
        };
      }
      return {
        available: true as const,
        categories: totals
          .filter((category) => category.amount > 0)
          .sort((a, b) => b.amount - a.amount)
          .slice(0, 6)
          .map(({ name, amount }) => ({ name, amount })),
      };
    }

    const MAX_EXPENSE_ROWS = 1_500;
    const expenses = await ctx.db
      .query("expenses")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_EXPENSE_ROWS + 1);
    if (expenses.length > MAX_EXPENSE_ROWS) {
      return {
        available: false as const,
        reason: "history_limit" as const,
        categories: [],
      };
    }

    const byCat = new Map<string, number>();
    const catNames = new Map<Id<"expenseCategories">, string>();
    for (const x of expenses) {
      if (x.currency !== "USD") continue; // single-currency chart for comparability
      if (!Number.isSafeInteger(x.amount) || x.amount <= 0) {
        return {
          available: false as const,
          reason: "invalid_data" as const,
          categories: [],
        };
      }
      let name = catNames.get(x.categoryId);
      if (name === undefined) {
        const category = await ctx.db.get(x.categoryId);
        if (!category || category.tenantId !== tenantId) {
          return {
            available: false as const,
            reason: "invalid_data" as const,
            categories: [],
          };
        }
        name = category.name;
        catNames.set(x.categoryId, name);
      }
      const total = (byCat.get(name) ?? 0) + x.amount;
      if (!Number.isSafeInteger(total)) {
        return {
          available: false as const,
          reason: "invalid_data" as const,
          categories: [],
        };
      }
      byCat.set(name, total);
    }
    return {
      available: true as const,
      categories: [...byCat.entries()]
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 6),
    };
  },
});
