import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  mutation as aggregateMutation,
  internalMutation as aggregateInternalMutation,
} from "./overviewAggregates";
import type { Doc, Id } from "./_generated/dataModel";
import {
  requireTenantId,
  requireUser,
  requireStaff,
  canCollect,
  canApprovePayments,
} from "./roles";
import { ROLES, currencyValidator } from "./schema";
import { isSyntheticOfficePayment } from "./overrideReconcile";
import { LIMITS } from "../lib/limits";
import {
  countTenantPaymentsByCurrencyAndStatus,
  isValidPaymentTotal,
  sumTenantPaymentsByCurrencyAndStatus,
} from "./financialAggregates";
import { paymentTotalsRollupReady } from "./overviewRollups";
import { linkedClientForCustomer } from "./clientAccess";
import { resolveTenantClientSearch } from "./clientDirectorySearch";
import { assertCollectorCanCollectClient } from "./collectionScope";
import {
  MAX_BALANCE_HISTORY_DOCUMENTS,
  recalculateClientBalanceWithBudget,
  type BalanceHistoryReadBudget,
} from "./clientBalance";

const MAX_LEGACY_PAYMENT_LIST_ROWS = 50;

// ── Queries ──────────────────────────────────────────────────────────────────

export const list = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
    ),
    mine: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) {
      if (!tenantId) return [];
      const own = await linkedClientForCustomer(ctx, tenantId, user._id);
      if (!own) return [];
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_client", (q) => q.eq("clientId", own._id))
        .take(MAX_LEGACY_PAYMENT_LIST_ROWS + 1);
      if (payments.length > MAX_LEGACY_PAYMENT_LIST_ROWS) {
        throw new Error(
          "This legacy payment list exceeds its safe 50-row limit; use the paginated collection feed",
        );
      }
      return payments
        .filter(
          (p) =>
            p.tenantId === tenantId &&
            p.status !== "rejected" &&
            (!args.status || p.status === args.status),
        )
        .sort((a, b) => b.createdAt - a.createdAt);
    }

    canCollect(user);
    if (!tenantId) return [];
    const status = args.status;
    let payments = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        status
          ? q.eq("tenantId", tenantId).eq("status", status)
          : q.eq("tenantId", tenantId),
      )
      .take(MAX_LEGACY_PAYMENT_LIST_ROWS + 1);
    if (payments.length > MAX_LEGACY_PAYMENT_LIST_ROWS) {
      throw new Error(
        "This legacy payment list exceeds its safe 50-row limit; use the paginated collection feed",
      );
    }
    if (args.mine || user.role === ROLES.COLLECTOR) {
      payments = payments.filter((payment) => payment.collectedBy === user._id);
    }
    return payments.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/** Pending collections for the admin's selected client-search bill only. */
export const pendingForBill = query({
  args: { billId: v.id("bills") },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    canApprovePayments(user);
    if (!tenantId) return { available: true as const, payments: [] };

    const bill = await ctx.db.get(args.billId);
    if (!bill || bill.tenantId !== tenantId)
      return { available: true as const, payments: [] };
    const client = await ctx.db.get(bill.clientId);
    if (!client || client.tenantId !== tenantId)
      return { available: false as const, payments: [] };

    const MAX_PENDING_ROWS_FOR_BILL = 100;
    const pending = await ctx.db
      .query("payments")
      .withIndex("by_bill_status", (q) =>
        q.eq("billId", bill._id).eq("status", "pending"),
      )
      .take(MAX_PENDING_ROWS_FOR_BILL + 1);
    if (pending.length > MAX_PENDING_ROWS_FOR_BILL) {
      return { available: false as const, payments: [] };
    }
    if (
      pending.some(
        (payment) =>
          payment.tenantId !== tenantId ||
          payment.clientId !== bill.clientId ||
          payment.currency !== bill.currency ||
          !Number.isSafeInteger(payment.amount) ||
          payment.amount <= 0,
      )
    )
      return { available: false as const, payments: [] };

    return {
      available: true as const,
      payments: pending.map(({ _id, amount, currency }) => ({
        _id,
        amount,
        currency,
      })),
    };
  },
});

/**
 * Payments enriched with the bill period and collector name — powers the
 * Collections review screen (list of collected bills, client, totals, approve).
 */
export const listWithBill = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { tenantId } = await requireTenantId(ctx);

    let payments;
    if (user.role === ROLES.CUSTOMER) {
      if (!tenantId) return [];
      const own = await linkedClientForCustomer(ctx, tenantId, user._id);
      if (!own) return [];
      payments = await ctx.db
        .query("payments")
        .withIndex("by_client", (q) => q.eq("clientId", own._id))
        .take(MAX_LEGACY_PAYMENT_LIST_ROWS + 1);
      if (payments.length > MAX_LEGACY_PAYMENT_LIST_ROWS) {
        throw new Error(
          "This legacy payment list exceeds its safe 50-row limit; use listWithBillPage",
        );
      }
      payments = payments.filter(
        (p) => p.tenantId === tenantId && p.status !== "rejected",
      );
    } else {
      canApprovePayments(user);
      if (!tenantId) return [];
      const status = args.status;
      payments = await ctx.db
        .query("payments")
        .withIndex("by_tenant_status", (q) =>
          status
            ? q.eq("tenantId", tenantId).eq("status", status)
            : q.eq("tenantId", tenantId),
        )
        .take(MAX_LEGACY_PAYMENT_LIST_ROWS + 1);
      if (payments.length > MAX_LEGACY_PAYMENT_LIST_ROWS) {
        throw new Error(
          "This legacy payment list exceeds its safe 50-row limit; use listWithBillPage",
        );
      }
    }
    if (args.status && user.role === ROLES.CUSTOMER) {
      payments = payments.filter((p) => p.status === args.status);
    }
    payments.sort((a, b) => b.createdAt - a.createdAt);

    return enrichPaymentRows(ctx, payments, tenantId);
  },
});

/** Bounded, cursor-paginated equivalent used by the web and mobile review inboxes. */
export const listWithBillPage = query({
  args: {
    status: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
    ),
    search: v.optional(v.string()),
    collectorId: v.optional(v.id("users")),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { tenantId } = await requireTenantId(ctx);
    const ownCollectorView = user.role === ROLES.COLLECTOR;
    if (ownCollectorView && args.collectorId && args.collectorId !== user._id) {
      throw new Error(
        "Forbidden: collectors can only view their own collections",
      );
    }
    if (args.collectorId && !ownCollectorView) {
      canApprovePayments(user);
      const collector = await ctx.db.get(args.collectorId);
      if (
        !collector ||
        collector.tenantId !== tenantId ||
        (collector.role !== ROLES.COLLECTOR &&
          collector.role !== ROLES.TENANT_ADMIN)
      ) {
        throw new Error("Collector filter is not available in this tenant");
      }
    }
    const paginationOpts = {
      ...args.paginationOpts,
      numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 50),
    };
    let page;
    if (user.role === ROLES.CUSTOMER) {
      if (!tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
      const own = await linkedClientForCustomer(ctx, tenantId, user._id);
      if (!own) return { page: [], isDone: true, continueCursor: "" };
      const paymentsQuery = ctx.db
        .query("payments")
        .withIndex("by_client_tenant_createdAt", (q) =>
          q.eq("clientId", own._id).eq("tenantId", tenantId),
        )
        .order("desc");
      page = await paymentsQuery.paginate(paginationOpts);
      // Filter only the bounded source page. Query-level filters can scan an
      // arbitrarily long run of rejected rows to fill one customer page.
      page = {
        ...page,
        page: page.page.filter(
          (payment) =>
            payment.status !== "rejected" &&
            (!args.status || payment.status === args.status),
        ),
      };
    } else if (args.search?.trim()) {
      if (!ownCollectorView) canApprovePayments(user);
      if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
      const search = args.search.trim();
      const resolution = await resolveTenantClientSearch(ctx, tenantId, search);
      if (resolution.status !== "found") {
        return { page: [], isDone: true, continueCursor: "" };
      }
      const client = resolution.client;
      const collectorId = ownCollectorView ? user._id : args.collectorId;
      const paymentsQuery = collectorId
        ? args.status
          ? ctx.db
              .query("payments")
              .withIndex("by_client_tenant_collector_status_createdAt", (q) =>
                q
                  .eq("clientId", client._id)
                  .eq("tenantId", tenantId)
                  .eq("collectedBy", collectorId)
                  .eq("status", args.status!),
              )
          : ctx.db
              .query("payments")
              .withIndex("by_client_tenant_collector_createdAt", (q) =>
                q
                  .eq("clientId", client._id)
                  .eq("tenantId", tenantId)
                  .eq("collectedBy", collectorId),
              )
        : args.status
          ? ctx.db
              .query("payments")
              .withIndex("by_client_tenant_status_createdAt", (q) =>
                q
                  .eq("clientId", client._id)
                  .eq("tenantId", tenantId)
                  .eq("status", args.status!),
              )
          : ctx.db
              .query("payments")
              .withIndex("by_client_tenant_createdAt", (q) =>
                q.eq("clientId", client._id).eq("tenantId", tenantId),
              );
      page = await paymentsQuery.order("desc").paginate(paginationOpts);
    } else {
      if (!ownCollectorView) canApprovePayments(user);
      if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
      const status = args.status;
      const collectorId = ownCollectorView ? user._id : args.collectorId;
      const paymentsQuery = collectorId
        ? status
          ? ctx.db
              .query("payments")
              .withIndex("by_tenant_collector_status_createdAt", (q) =>
                q
                  .eq("tenantId", tenantId)
                  .eq("collectedBy", collectorId)
                  .eq("status", status),
              )
          : ctx.db
              .query("payments")
              .withIndex("by_tenant_collector_createdAt", (q) =>
                q.eq("tenantId", tenantId).eq("collectedBy", collectorId),
              )
        : status
          ? ctx.db
              .query("payments")
              .withIndex("by_tenant_status_createdAt", (q) =>
                q.eq("tenantId", tenantId).eq("status", status),
              )
          : ctx.db
              .query("payments")
              .withIndex("by_tenant_createdAt", (q) =>
                q.eq("tenantId", tenantId),
              );
      page = await paymentsQuery.order("desc").paginate(paginationOpts);
    }
    return { ...page, page: await enrichPaymentRows(ctx, page.page, tenantId) };
  },
});

/** Complete, bounded collector filter options; never infer users from loaded payments. */
export const collectorOptions = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const { tenantId } = await requireTenantId(ctx);
    canApprovePayments(user);
    if (!tenantId) return [];
    const [collectors, admins] = await Promise.all([
      ctx.db
        .query("users")
        .withIndex("by_tenant_role", (q) =>
          q.eq("tenantId", tenantId).eq("role", ROLES.COLLECTOR),
        )
        .take(501),
      ctx.db
        .query("users")
        .withIndex("by_tenant_role", (q) =>
          q.eq("tenantId", tenantId).eq("role", ROLES.TENANT_ADMIN),
        )
        .take(501),
    ]);
    if (collectors.length > 500 || admins.length > 500) {
      throw new Error(
        "Collector filter list exceeds the safe limit; narrow it using a search-based picker",
      );
    }
    return [...collectors, ...admins]
      .map((candidate) => ({
        value: candidate._id,
        label: candidate.name ?? candidate.phone ?? "—",
      }))
      .sort(
        (left, right) =>
          left.label.localeCompare(right.label) ||
          left.value.localeCompare(right.value),
      );
  },
});

async function enrichPaymentRows(
  ctx: QueryCtx,
  payments: Doc<"payments">[],
  tenantId: Id<"tenants"> | null,
) {
  const zoneByClient = new Map<string, string>();
  const unavailableZoneClientIds = new Set<string>();
  const clientIds = [...new Set(payments.map((payment) => payment.clientId))];
  const clientRows = await Promise.all(
    clientIds.map((clientId) => ctx.db.get(clientId)),
  );
  const clientById = new Map(
    clientIds.map((clientId, index) => {
      const client = clientRows[index];
      return [
        clientId,
        client?.tenantId === tenantId && client._id === clientId
          ? {
              name: client.name,
              family: client.family,
              code: client.code,
              status: client.status,
            }
          : null,
      ] as const;
    }),
  );
  for (const clientId of clientIds) {
    if (!clientById.get(clientId)) unavailableZoneClientIds.add(clientId);
  }
  if (tenantId) {
    const zoneResults = await Promise.all(
      clientIds.map(async (clientId) => {
        const [cables, switches] = await Promise.all([
          ctx.db
            .query("tvCables")
            .withIndex("by_client", (q) => q.eq("clientId", clientId))
            .take(51),
          ctx.db
            .query("switches")
            .withIndex("by_client", (q) => q.eq("clientId", clientId))
            .take(51),
        ]);
        if (cables.length > 50 || switches.length > 50) {
          return { clientId, unavailable: true, zone: "" };
        }
        const cabinetIds = new Set<Id<"cabinets">>();
        for (const cable of cables)
          if (cable.tenantId === tenantId) cabinetIds.add(cable.cabinetId);
        for (const sw of switches)
          if (sw.tenantId === tenantId) cabinetIds.add(sw.cabinetId);
        const cabinets = await Promise.all(
          [...cabinetIds].map((cabinetId) => ctx.db.get(cabinetId)),
        );
        let unavailable = false;
        let zone = "";
        for (const cabinet of cabinets) {
          if (cabinet && cabinet.tenantId !== tenantId) {
            unavailable = true;
            continue;
          }
          if (!zone && cabinet?.tenantId === tenantId && cabinet.zone) {
            zone = cabinet.zone;
          }
        }
        return { clientId, unavailable, zone };
      }),
    );
    for (const result of zoneResults) {
      if (result.unavailable) unavailableZoneClientIds.add(result.clientId);
      if (result.zone) zoneByClient.set(result.clientId, result.zone);
    }
  }
  const billIds = [...new Set(payments.map((p) => p.billId))];
  const collectorIds = [...new Set(payments.map((p) => p.collectedBy))];
  const [billRows, collectorRows] = await Promise.all([
    Promise.all(billIds.map((id) => ctx.db.get(id))),
    Promise.all(collectorIds.map((id) => ctx.db.get(id))),
  ]);
  const billById = new Map<string, Doc<"bills">>(
    billRows
      .filter((row): row is Doc<"bills"> => row !== null)
      .map((row) => [row._id, row]),
  );
  const collectorById = new Map<string, Doc<"users">>(
    collectorRows
      .filter((row): row is Doc<"users"> => row !== null)
      .map((row) => [row._id, row]),
  );
  return payments.map((payment) => {
    const billRecord = billById.get(payment.billId);
    const bill =
      billRecord?.tenantId === payment.tenantId &&
      billRecord.clientId === payment.clientId
        ? billRecord
        : null;
    const collectorRecord = collectorById.get(payment.collectedBy);
    const collector =
      collectorRecord?.tenantId === payment.tenantId ||
      collectorRecord?.role === ROLES.PLATFORM_ADMIN
        ? collectorRecord
        : null;
    const client = clientById.get(payment.clientId);
    return {
      ...payment,
      billYear: bill?.year,
      billMonth: bill?.month,
      billNumber: bill?.number,
      collectorName: collector?.name ?? collector?.phone ?? "—",
      collectorRole: collector?.role,
      ...(client
        ? {
            clientName: client.name,
            clientFamily: client.family,
            clientCode: client.code,
            clientStatus: client.status,
          }
        : {}),
      clientZone: zoneByClient.get(payment.clientId) ?? "",
      clientZoneAvailable: !unavailableZoneClientIds.has(payment.clientId),
    };
  });
}

/**
 * Per-currency totals over this tenant's payments — powers the Collections
 * summary card without streaming every row to the client.
 */
const MAX_COLLECTION_TOTAL_HISTORY = 8_000;
const paymentCurrencyTotalsValidator = v.array(
  v.object({
    currency: currencyValidator,
    pending: v.number(),
    approved: v.number(),
    total: v.number(),
  }),
);

export const totalsByCurrency = query({
  args: {},
  returns: v.union(
    v.object({
      available: v.literal(true),
      totalRecordCount: v.number(),
      totals: paymentCurrencyTotalsValidator,
    }),
    v.object({
      available: v.literal(false),
      totalRecordCount: v.null(),
      totals: paymentCurrencyTotalsValidator,
    }),
  ),
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const { tenantId } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER || !tenantId) {
      return { available: true as const, totalRecordCount: 0, totals: [] };
    }
    canApprovePayments(user);

    if (await paymentTotalsRollupReady(ctx)) {
      const [usdPending, usdApproved, lbpPending, lbpApproved] =
        await sumTenantPaymentsByCurrencyAndStatus(ctx, tenantId);
      const counts = await countTenantPaymentsByCurrencyAndStatus(
        ctx,
        tenantId,
      );
      const totalRecordCount = counts.reduce((sum, count) => sum + count, 0);
      if (!Number.isSafeInteger(totalRecordCount) || totalRecordCount < 0) {
        throw new Error(
          "Collection record count exceeds the safe integer range",
        );
      }
      const totals = [
        {
          currency: "USD" as const,
          pending: usdPending,
          approved: usdApproved,
        },
        {
          currency: "LBP" as const,
          pending: lbpPending,
          approved: lbpApproved,
        },
      ]
        .map((amounts) => {
          const total = amounts.pending + amounts.approved;
          if (
            !isValidPaymentTotal(amounts.pending) ||
            !isValidPaymentTotal(amounts.approved) ||
            !isValidPaymentTotal(total)
          ) {
            throw new Error(
              "Collection totals exceed safe integer cents; review is required",
            );
          }
          return { ...amounts, total };
        })
        .filter((amounts) => amounts.total > 0);
      return { available: true as const, totalRecordCount, totals };
    }

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_tenant_createdAt", (q) => q.eq("tenantId", tenantId))
      .take(MAX_COLLECTION_TOTAL_HISTORY + 1);
    if (payments.length > MAX_COLLECTION_TOTAL_HISTORY) {
      return { available: false as const, totalRecordCount: null, totals: [] };
    }

    // Aggregate server-side; group currency first so per-currency totals are
    // O(currencies), not O(rows), on the aggregation pass.
    const byCurrency = new Map<
      Doc<"payments">["currency"],
      { pending: number; approved: number }
    >();
    const addPayment = (
      currency: Doc<"payments">["currency"],
      status: "pending" | "approved",
      amount: number,
    ) => {
      if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error(
          "Collection totals contain an invalid amount; review is required",
        );
      }
      let t = byCurrency.get(currency);
      if (!t) {
        t = { pending: 0, approved: 0 };
        byCurrency.set(currency, t);
      }
      const next = t[status] + amount;
      if (!Number.isSafeInteger(next)) {
        throw new Error(
          "Collection totals exceed safe integer cents; review is required",
        );
      }
      t[status] = next;
    };
    for (const payment of payments) {
      if (payment.status === "pending" || payment.status === "approved") {
        addPayment(payment.currency, payment.status, payment.amount);
      }
    }
    // Stable, readable order: USD first, then alphabetical (matches lib).
    const totals = [...byCurrency.entries()]
      .map(([currency, t]) => {
        const total = t.pending + t.approved;
        if (!Number.isSafeInteger(total)) {
          throw new Error(
            "Collection totals exceed safe integer cents; review is required",
          );
        }
        return { currency, ...t, total };
      })
      .sort((a, b) =>
        a.currency === "USD"
          ? -1
          : b.currency === "USD"
            ? 1
            : a.currency.localeCompare(b.currency),
      );
    return {
      available: true as const,
      totalRecordCount: payments.length,
      totals,
    };
  },
});

/**
 * Compact, bounded activity summary for the mobile admin dashboard. The
 * caller supplies the selected period start (local-day/week/month boundaries
 * are a UI concern); if the period is too dense, return an explicit state
 * instead of a partial financial total.
 */
const MAX_DASHBOARD_ACTIVITY_ROWS = 1_000;

export const dashboardActivity = query({
  args: { since: v.number() },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    canApprovePayments(user);
    if (!Number.isSafeInteger(args.since) || args.since < 0) {
      throw new Error("Invalid dashboard collection period");
    }
    if (!tenantId) {
      return { tooMany: false, hasPending: false, byCollectorCurrency: [] };
    }

    const [recentPayments, pendingPayment] = await Promise.all([
      ctx.db
        .query("payments")
        .withIndex("by_tenant_createdAt", (q) =>
          q.eq("tenantId", tenantId).gte("createdAt", args.since),
        )
        .order("desc")
        .take(MAX_DASHBOARD_ACTIVITY_ROWS + 1),
      ctx.db
        .query("payments")
        .withIndex("by_tenant_status", (q) =>
          q.eq("tenantId", tenantId).eq("status", "pending"),
        )
        .first(),
    ]);

    if (recentPayments.length > MAX_DASHBOARD_ACTIVITY_ROWS) {
      return {
        tooMany: true,
        hasPending: pendingPayment !== null,
        byCollectorCurrency: [],
      };
    }

    const totals = new Map<
      Id<"users">,
      Map<string, { total: number; count: number }>
    >();
    for (const payment of recentPayments) {
      if (payment.status === "rejected") continue;
      if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
        throw new Error(
          "Dashboard activity contains an invalid collection amount",
        );
      }
      const currencies = totals.get(payment.collectedBy) ?? new Map();
      const current = currencies.get(payment.currency) ?? {
        total: 0,
        count: 0,
      };
      const total = current.total + payment.amount;
      if (!Number.isSafeInteger(total)) {
        throw new Error("Dashboard activity total exceeds safe integer cents");
      }
      currencies.set(payment.currency, { total, count: current.count + 1 });
      totals.set(payment.collectedBy, currencies);
    }

    const collectors = await Promise.all(
      [...totals.keys()].map(
        async (collectorId) =>
          [collectorId, await ctx.db.get(collectorId)] as const,
      ),
    );
    const collectorById = new Map(collectors);
    const byCollectorCurrency = [...totals].flatMap(
      ([collectorId, currencies]) => {
        const collector = collectorById.get(collectorId);
        const name =
          collector?.tenantId === tenantId ||
          collector?.role === ROLES.PLATFORM_ADMIN
            ? (collector.name ?? collector.phone ?? "Unknown")
            : "Unknown";
        return [...currencies].map(([currency, total]) => ({
          collectedBy: collectorId,
          collectorName: name,
          currency,
          ...total,
        }));
      },
    );

    return {
      tooMany: false,
      hasPending: pendingPayment !== null,
      byCollectorCurrency: byCollectorCurrency.sort(
        (a, b) => b.total - a.total,
      ),
    };
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

/** Collector records a collection against an open bill. */
export const record = aggregateMutation({
  args: {
    billId: v.id("bills"),
    amount: v.number(),
    method: v.union(v.literal("cash"), v.literal("transfer")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canCollect(user);
    const { tenantId } = await requireTenantId(ctx);

    const bill = await ctx.db.get(args.billId);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    const client = await ctx.db.get(bill.clientId);
    if (
      !client ||
      client.tenantId !== bill.tenantId ||
      bill.tenantId !== tenantId
    ) {
      throw new Error("Bill/client relationship is invalid for this tenant");
    }
    if (client.status === "archived") {
      throw new Error("Collections are unavailable for archived clients");
    }
    await assertCollectorCanCollectClient(ctx, user, tenantId, client._id);
    if (bill.status !== "open" && bill.status !== "partial") {
      throw new Error(
        `Bill is ${bill.status}; only open or partially paid bills can be collected`,
      );
    }
    if (!Number.isSafeInteger(bill.total) || bill.total <= 0) {
      throw new Error(
        "Bill total must be positive safe integer cents to record a collection",
      );
    }

    if (!Number.isSafeInteger(args.amount) || args.amount <= 0) {
      throw new Error("Amount must be a positive integer of cents");
    }
    const note = args.note?.trim();
    if (
      note &&
      (note.length > LIMITS.shortText || isSyntheticOfficePayment(note))
    ) {
      throw new Error(
        "Collection note is too long or uses a reserved office marker",
      );
    }
    // Remaining due counts BOTH approved and pending payments — a pending
    // collection reserves its slice of the bill, so two identical double-click
    // submissions can't both slip through (they'd over-pay once both were
    // approved). Rejected payments free their reservation.
    const billPayments = await paymentsForBill(ctx, args.billId);
    assertPaymentHistoryMatchesBill(bill, billPayments);
    const reserved = sumPaymentAmounts(
      billPayments,
      (payment) =>
        payment.status === "approved" || payment.status === "pending",
    );
    const totalReserved = reserved + args.amount;
    if (!Number.isSafeInteger(totalReserved) || totalReserved > bill.total) {
      throw new Error(
        `Amount exceeds remaining due (${((bill.total - reserved) / 100).toFixed(2)})`,
      );
    }
    // Duplicate guard: identical amount on the same bill within 30s from the
    // same collector is almost certainly a double-submit.
    const dup = billPayments.find(
      (p) =>
        p.status === "pending" &&
        p.amount === args.amount &&
        p.collectedBy === user._id &&
        Date.now() - p.createdAt < 30_000,
    );
    if (dup) {
      throw new Error(
        "This exact collection was just recorded and is awaiting approval — check the Collections page",
      );
    }

    const paymentId = await ctx.db.insert("payments", {
      tenantId: bill.tenantId,
      billId: args.billId,
      clientId: bill.clientId,
      amount: args.amount,
      currency: bill.currency,
      method: args.method,
      note,
      status: "pending",
      collectedBy: user._id,
      createdAt: Date.now(),
    });

    await ctx.db.insert("events", {
      tenantId: bill.tenantId,
      type: "payment.created",
      entity: "payments",
      entityId: paymentId,
      actorId: user._id,
      clientId: bill.clientId,
      at: Date.now(),
      summary: `Collection pending approval: ${args.amount / 100} ${bill.currency}`,
    });

    return paymentId;
  },
});

async function approvedAmountForBill(
  ctx: MutationCtx,
  bill: Doc<"bills">,
  budget: BalanceHistoryReadBudget,
): Promise<number> {
  const payments = await paymentsForBill(ctx, bill._id, budget.remaining);
  budget.remaining -= payments.length;
  assertPaymentHistoryMatchesBill(bill, payments);
  return sumPaymentAmounts(
    payments,
    (payment) => payment.status === "approved",
  );
}

function assertPaymentHistoryMatchesBill(
  bill: Doc<"bills">,
  payments: readonly Doc<"payments">[],
): void {
  if (
    payments.some(
      (payment) =>
        payment.billId !== bill._id ||
        payment.tenantId !== bill.tenantId ||
        payment.clientId !== bill.clientId ||
        payment.currency !== bill.currency,
    )
  ) {
    throw new Error(
      "Payment history contains a record inconsistent with its bill",
    );
  }
}

/** A single bill should not require an unbounded read to validate a collection. */
const MAX_PAYMENTS_PER_BILL = 8_000;

async function paymentsForBill(
  ctx: MutationCtx,
  billId: Id<"bills">,
  maxDocuments = MAX_PAYMENTS_PER_BILL,
): Promise<Doc<"payments">[]> {
  const boundedLimit = Math.min(MAX_PAYMENTS_PER_BILL, maxDocuments);
  const payments = await ctx.db
    .query("payments")
    .withIndex("by_bill", (q) => q.eq("billId", billId))
    .take(boundedLimit + 1);
  if (payments.length > boundedLimit) {
    if (boundedLimit < MAX_PAYMENTS_PER_BILL) {
      throw new Error(
        "Bulk payment approval exceeds the safe aggregate history read budget; approve a smaller batch",
      );
    }
    throw new Error(
      "This bill has too many payment records for a safe single-operation update",
    );
  }
  return payments;
}

function sumPaymentAmounts(
  payments: readonly Doc<"payments">[],
  include: (payment: Doc<"payments">) => boolean,
): number {
  let total = 0;
  for (const payment of payments) {
    if (!include(payment)) continue;
    if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
      throw new Error("Payment history contains an invalid amount");
    }
    total += payment.amount;
    if (!Number.isSafeInteger(total)) {
      throw new Error("Payment history exceeds safe integer cents");
    }
  }
  return total;
}

async function assertPaymentMatchesBill(
  ctx: MutationCtx,
  payment: Doc<"payments">,
  bill: Doc<"bills">,
): Promise<void> {
  const client = await ctx.db.get(bill.clientId);
  if (
    payment.tenantId !== bill.tenantId ||
    payment.clientId !== bill.clientId ||
    payment.currency !== bill.currency ||
    !Number.isSafeInteger(payment.amount) ||
    payment.amount <= 0 ||
    !Number.isSafeInteger(bill.total) ||
    bill.total <= 0 ||
    !client ||
    client.tenantId !== bill.tenantId
  ) {
    throw new Error("Payment, bill, and client relationship is inconsistent");
  }
  if (client.status === "archived") {
    throw new Error("Collections cannot change bills for archived clients");
  }
}

/** Tenant admin approves a pending collection and refreshes bill/client balances. */
export const approve = aggregateMutation({
  args: { id: v.id("payments") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const payment = await ctx.db.get(args.id);
    if (!payment) throw new Error("Payment not found");
    await requireStaff(ctx, payment.tenantId);
    if (payment.status !== "pending")
      throw new Error(`Payment already ${payment.status}`);

    const bill = await ctx.db.get(payment.billId);
    if (!bill) throw new Error("Bill no longer exists");
    await assertPaymentMatchesBill(ctx, payment, bill);
    // Voided bills keep PENDING collections (voidBill only refuses approved
    // ones). Approving one would resurrect the voided bill to "paid" and
    // subtract its total from balanceDue a second time (void already did),
    // so approval is refused — reject the payment instead.
    if (bill.status === "void") {
      throw new Error(
        "This bill was voided — reject the payment instead of approving it",
      );
    }

    const historyReadBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    const paidBefore = await approvedAmountForBill(
      ctx,
      bill,
      historyReadBudget,
    );
    if (paidBefore + payment.amount > bill.total) {
      throw new Error("Approving this collection would exceed the bill total");
    }

    await ctx.db.patch(args.id, {
      status: "approved",
      reviewedBy: user._id,
      reviewedAt: Date.now(),
    });

    const paidSoFar = paidBefore + payment.amount;
    const nextStatus = paidSoFar >= bill.total ? "paid" : "partial";
    if (bill.status !== nextStatus) {
      await ctx.db.patch(bill._id, {
        status: nextStatus,
        updatedAt: Date.now(),
      });
    }
    await recalculateClientBalanceWithBudget(
      ctx,
      bill.tenantId,
      bill.clientId,
      historyReadBudget,
    );

    await ctx.db.insert("events", {
      tenantId: payment.tenantId,
      type: "payment.approved",
      entity: "payments",
      entityId: args.id,
      actorId: user._id,
      clientId: payment.clientId,
      at: Date.now(),
      summary: `Collection approved: ${payment.amount / 100} ${payment.currency}`,
    });
  },
});

/**
 * @deprecated Use the bounded `approveMany` from the client (chunked by 500).
 * Kept temporarily for compatibility; prefer not calling it from new code.
 * Unbounded tenant-wide mutations collide with Convex's write ceilings on
 * large tenants.
 */
export const approveAll = aggregateMutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const pending = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "pending"),
      )
      .take(APPROVE_MANY_MAX + 1);
    if (pending.length > APPROVE_MANY_MAX) {
      throw new Error(
        `Too many pending collections; use selective approval in batches of ${APPROVE_MANY_MAX}`,
      );
    }
    return doApproveMany(ctx, user, pending);
  },
});

/** Hard cap for one selective bulk approval (mutation write budget). */
const APPROVE_MANY_MAX = 500;

/**
 * Approve a specific set of pending collections (the ones the admin
 * selected/filtered in the table). Reuses the same per-bill due-limit logic
 * as approveAll: over-covering payments are rejected, fully-covered bills
 * flip to paid. Stale or inaccessible selected IDs fail before any writes so a
 * caller cannot receive a successful-looking partial approval.
 */
export const approveMany = aggregateMutation({
  args: { ids: v.array(v.id("payments")) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");
    await requireStaff(ctx, tenantId);
    if (args.ids.length > APPROVE_MANY_MAX) {
      throw new Error(`Too many collections at once (max ${APPROVE_MANY_MAX})`);
    }
    const seen = new Set<Id<"payments">>();
    const uniqueIds = args.ids.filter((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const targets = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
    if (
      targets.some(
        (payment) =>
          !payment ||
          payment.tenantId !== tenantId ||
          payment.status !== "pending",
      )
    ) {
      throw new Error(
        "One or more selected collections are unavailable or no longer pending; refresh and retry",
      );
    }
    const pending = targets.filter(
      (payment): payment is Doc<"payments"> => payment !== null,
    );
    return doApproveMany(ctx, user, pending);
  },
});

/**
 * Shared bulk-approval engine for approveAll (tenant-wide) and approveMany
 * (admin-selected subset). Mutates only the given payments; oldest-first
 * wins the per-bill due race.
 */
async function doApproveMany(
  ctx: MutationCtx,
  user: Doc<"users">,
  pending: Doc<"payments">[],
): Promise<{ approved: number; rejected: number; total: number }> {
  pending.sort((a, b) => a.createdAt - b.createdAt); // oldest first

  // Group remaining approved amounts per bill to enforce the due limit.
  const approvedPerBill = new Map<string, number>();
  const billCache = new Map<string, Doc<"bills"> | null>();
  const getBill = async (id: Id<"bills">) => {
    if (!billCache.has(id)) billCache.set(id, await ctx.db.get(id));
    return billCache.get(id)!;
  };
  const historyReadBudget: BalanceHistoryReadBudget = {
    remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
  };
  for (const p of pending) {
    const key = p.billId;
    const bill = await getBill(key);
    if (bill) {
      // Validate every selected payment before the write phase, including
      // payments that will be rejected because their bill is void. The normal
      // approval path performs this check later, but the void/missing branch
      // must not turn a contradictory tenant/client/currency link into a
      // successful state change.
      await assertPaymentMatchesBill(ctx, p, bill);
    } else {
      const client = await ctx.db.get(p.clientId);
      if (
        !client ||
        client.tenantId !== p.tenantId ||
        !Number.isSafeInteger(p.amount) ||
        p.amount <= 0
      ) {
        throw new Error(
          "Payment, bill, and client relationship is inconsistent",
        );
      }
      if (client.status === "archived") {
        throw new Error("Collections are unavailable for archived clients");
      }
    }
    if (!approvedPerBill.has(key)) {
      const approved = bill
        ? await approvedAmountForBill(ctx, bill, historyReadBudget)
        : 0;
      approvedPerBill.set(key, bill ? approved : 0);
    }
  }

  // Preflight the returned batch total before the first write. Individual
  // bills can each be within range while the aggregate result across many
  // bills is not exactly representable as integer cents.
  const plannedApprovedPerBill = new Map(approvedPerBill);
  let plannedApprovedTotal = 0;
  for (const payment of pending) {
    const bill = await getBill(payment.billId);
    if (!bill || bill.status === "void") continue;
    const alreadyApproved = plannedApprovedPerBill.get(payment.billId) ?? 0;
    if (alreadyApproved + payment.amount <= bill.total) {
      plannedApprovedTotal += payment.amount;
      if (!Number.isSafeInteger(plannedApprovedTotal)) {
        throw new Error(
          "Bulk approved collection total exceeds safe integer cents",
        );
      }
      plannedApprovedPerBill.set(
        payment.billId,
        alreadyApproved + payment.amount,
      );
    }
  }

  let approvedCount = 0;
  let approvedTotal = 0;
  let rejectedCount = 0;
  const now = Date.now();
  const billsChanged = new Set<Id<"bills">>();

  for (const p of pending) {
    const bill = await getBill(p.billId);
    if (!bill || bill.status === "void") {
      await ctx.db.patch(p._id, {
        status: "rejected",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      rejectedCount++;
      await ctx.db.insert("events", {
        tenantId: p.tenantId,
        type: "payment.rejected",
        entity: "payments",
        entityId: p._id,
        actorId: user._id,
        clientId: p.clientId,
        at: now,
        summary: "Bulk approve: rejected — bill missing or void",
      });
      continue;
    }
    const alreadyApproved = approvedPerBill.get(p.billId) ?? 0;
    if (alreadyApproved + p.amount <= bill.total) {
      await ctx.db.patch(p._id, {
        status: "approved",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      approvedPerBill.set(p.billId, alreadyApproved + p.amount);
      billsChanged.add(p.billId);
      approvedCount++;
      approvedTotal += p.amount;
      await ctx.db.insert("events", {
        tenantId: p.tenantId,
        type: "payment.approved",
        entity: "payments",
        entityId: p._id,
        actorId: user._id,
        clientId: p.clientId,
        at: now,
        summary: `Collection approved (bulk): ${p.amount / 100} ${p.currency}`,
      });
    } else {
      await ctx.db.patch(p._id, {
        status: "rejected",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      rejectedCount++;
      await ctx.db.insert("events", {
        tenantId: p.tenantId,
        type: "payment.rejected",
        entity: "payments",
        entityId: p._id,
        actorId: user._id,
        clientId: p.clientId,
        at: now,
        summary: `Bulk approve: rejected — exceeds remaining due`,
      });
    }
  }

  // Keep bill states and cached client balances aligned with approved funds.
  const clientsChanged = new Set<Id<"clients">>();
  for (const billId of billsChanged) {
    const bill = await getBill(billId);
    if (!bill || bill.status === "void") continue;
    const paid = approvedPerBill.get(billId) ?? 0;
    const status = paid >= bill.total ? "paid" : "partial";
    if (bill.status !== status)
      await ctx.db.patch(billId, { status, updatedAt: now });
    clientsChanged.add(bill.clientId);
  }
  for (const clientId of clientsChanged) {
    const bill = [...billsChanged]
      .map((id) => billCache.get(id))
      .find((row) => row?.clientId === clientId);
    if (bill) {
      await recalculateClientBalanceWithBudget(
        ctx,
        bill.tenantId,
        clientId,
        historyReadBudget,
      );
    }
  }

  return {
    approved: approvedCount,
    rejected: rejectedCount,
    total: approvedTotal,
  };
}

/** Internal: record a payment without permission checks (demo seeding). */
export const recordInternal = aggregateInternalMutation({
  args: {
    tenantId: v.id("tenants"),
    billId: v.id("bills"),
    clientId: v.id("clients"),
    amount: v.number(),
    currency: currencyValidator,
    method: v.union(v.literal("cash"), v.literal("transfer")),
    collectedBy: v.id("users"),
  },
  handler: async (ctx, args) => {
    const bill = await ctx.db.get(args.billId);
    const client = await ctx.db.get(args.clientId);
    const collector = await ctx.db.get(args.collectedBy);
    if (!bill || !client || !collector) {
      throw new Error(
        "Internal collection references a missing bill, client, or collector",
      );
    }
    if (
      bill.tenantId !== args.tenantId ||
      bill.clientId !== args.clientId ||
      bill.currency !== args.currency ||
      client.tenantId !== bill.tenantId ||
      collector.tenantId !== bill.tenantId
    ) {
      throw new Error(
        "Internal collection bill, client, currency, or tenant relationship is inconsistent",
      );
    }
    if (client.status === "archived") {
      throw new Error("Collections are unavailable for archived clients");
    }
    if (
      collector.role !== ROLES.COLLECTOR &&
      collector.role !== ROLES.TENANT_ADMIN &&
      collector.role !== ROLES.PLATFORM_ADMIN
    ) {
      throw new Error("Internal collection actor is not allowed to collect");
    }
    if (bill.status !== "open" && bill.status !== "partial") {
      throw new Error(
        `Bill is ${bill.status}; only open or partially paid bills can be collected`,
      );
    }
    if (!Number.isSafeInteger(bill.total) || bill.total <= 0) {
      throw new Error(
        "Bill total must be positive safe integer cents to record a collection",
      );
    }
    if (!Number.isSafeInteger(args.amount) || args.amount <= 0) {
      throw new Error("Amount must be a positive integer of cents");
    }
    const billPayments = await paymentsForBill(ctx, bill._id);
    assertPaymentHistoryMatchesBill(bill, billPayments);
    const reserved = sumPaymentAmounts(
      billPayments,
      (payment) =>
        payment.status === "approved" || payment.status === "pending",
    );
    const totalReserved = reserved + args.amount;
    if (!Number.isSafeInteger(totalReserved) || totalReserved > bill.total) {
      throw new Error("Internal collection exceeds the bill's remaining due");
    }

    const paymentId = await ctx.db.insert("payments", {
      tenantId: args.tenantId,
      billId: args.billId,
      clientId: args.clientId,
      amount: args.amount,
      currency: args.currency,
      method: args.method,
      status: "pending",
      collectedBy: args.collectedBy,
      createdAt: Date.now(),
    });
    await ctx.db.insert("events", {
      tenantId: args.tenantId,
      type: "payment.created",
      entity: "payments",
      entityId: paymentId,
      actorId: args.collectedBy,
      clientId: args.clientId,
      at: Date.now(),
      summary: `Collection pending approval: ${(args.amount / 100).toFixed(2)} ${args.currency}`,
    });
    return paymentId;
  },
});

/**
 * Internal: approve a pending payment without permission checks (demo
 * seeding). Flips the bill to paid and adjusts the client balance when the
 * approved amount covers it — mirrors the public approve mutation.
 */
export const approveInternal = aggregateInternalMutation({
  args: { paymentId: v.id("payments") },
  handler: async (ctx, args) => {
    const payment = await ctx.db.get(args.paymentId);
    if (!payment || payment.status !== "pending") return;
    const bill = await ctx.db.get(payment.billId);
    if (!bill) return;
    await assertPaymentMatchesBill(ctx, payment, bill);
    // Never approve against a voided bill (same corruption as the public
    // approve path): mark the payment rejected instead of resurrecting it.
    if (bill.status === "void") {
      await ctx.db.patch(args.paymentId, {
        status: "rejected",
        reviewedAt: Date.now(),
      });
      return;
    }

    const historyReadBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    const paidBefore = await approvedAmountForBill(
      ctx,
      bill,
      historyReadBudget,
    );
    if (paidBefore + payment.amount > bill.total) {
      await ctx.db.patch(args.paymentId, {
        status: "rejected",
        reviewedAt: Date.now(),
      });
      return;
    }

    await ctx.db.patch(args.paymentId, {
      status: "approved",
      reviewedAt: Date.now(),
    });
    const paidSoFar = paidBefore + payment.amount;
    const nextStatus = paidSoFar >= bill.total ? "paid" : "partial";
    if (bill.status !== nextStatus) {
      await ctx.db.patch(bill._id, {
        status: nextStatus,
        updatedAt: Date.now(),
      });
    }
    await recalculateClientBalanceWithBudget(
      ctx,
      bill.tenantId,
      bill.clientId,
      historyReadBudget,
    );
    await ctx.db.insert("events", {
      tenantId: payment.tenantId,
      type: "payment.approved",
      entity: "payments",
      entityId: args.paymentId,
      clientId: payment.clientId,
      at: Date.now(),
      summary: `Collection approved (seed): ${payment.amount / 100} ${payment.currency}`,
    });
  },
});

export const reject = aggregateMutation({
  args: { id: v.id("payments"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const payment = await ctx.db.get(args.id);
    if (!payment) throw new Error("Payment not found");
    await requireStaff(ctx, payment.tenantId);
    if (payment.status !== "pending")
      throw new Error(`Payment already ${payment.status}`);

    const [bill, client] = await Promise.all([
      ctx.db.get(payment.billId),
      ctx.db.get(payment.clientId),
    ]);
    if (!client || client.tenantId !== payment.tenantId) {
      throw new Error(
        "Collection client is missing or belongs to another tenant",
      );
    }
    if (client.status === "archived") {
      throw new Error("Collections are unavailable for archived clients");
    }
    // A deleted bill can still leave a pending collection that must be
    // rejected. When the bill exists, do not mutate a contradictory link.
    if (
      bill &&
      (bill.tenantId !== payment.tenantId ||
        bill.clientId !== payment.clientId ||
        bill.currency !== payment.currency)
    ) {
      throw new Error(
        "Collection, bill, and client relationship is inconsistent",
      );
    }
    if (args.reason !== undefined && args.reason.length > LIMITS.shortText) {
      throw new Error(
        `Rejection reason must be ${LIMITS.shortText} characters or fewer`,
      );
    }

    await ctx.db.patch(args.id, {
      status: "rejected",
      reviewedBy: user._id,
      reviewedAt: Date.now(),
      note: args.reason ?? payment.note,
    });

    await ctx.db.insert("events", {
      tenantId: payment.tenantId,
      type: "payment.rejected",
      entity: "payments",
      entityId: args.id,
      actorId: user._id,
      clientId: payment.clientId,
      at: Date.now(),
      summary: `Collection rejected${args.reason ? `: ${args.reason}` : ""}`,
    });
  },
});

/** Change an approved collection back to a reviewable/rejected state. */
export const changeApprovedStatus = aggregateMutation({
  args: {
    id: v.id("payments"),
    status: v.union(v.literal("pending"), v.literal("rejected")),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const payment = await ctx.db.get(args.id);
    if (!payment) throw new Error("Payment not found");
    await requireStaff(ctx, payment.tenantId);
    if (payment.status !== "approved")
      throw new Error("Only approved collections can be changed here");

    const bill = await ctx.db.get(payment.billId);
    if (!bill) throw new Error("Bill no longer exists");
    await assertPaymentMatchesBill(ctx, payment, bill);
    if (bill.status === "void")
      throw new Error(
        "A void bill cannot be changed through collection review",
      );

    const historyReadBudget: BalanceHistoryReadBudget = {
      remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
    };
    const history = await paymentsForBill(
      ctx,
      bill._id,
      historyReadBudget.remaining,
    );
    historyReadBudget.remaining -= history.length;
    assertPaymentHistoryMatchesBill(bill, history);
    const approvedOther = sumPaymentAmounts(
      history,
      (row) => row._id !== payment._id && row.status === "approved",
    );
    if (args.status === "pending") {
      const pendingOther = sumPaymentAmounts(
        history,
        (row) => row._id !== payment._id && row.status === "pending",
      );
      if (approvedOther + pendingOther + payment.amount > bill.total) {
        throw new Error(
          "Moving this collection to pending would exceed the bill total",
        );
      }
    }

    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: args.status,
      reviewedBy: user._id,
      reviewedAt: now,
    });
    const nextBillStatus =
      approvedOther >= bill.total
        ? "paid"
        : approvedOther > 0
          ? "partial"
          : "open";
    if (bill.status !== nextBillStatus)
      await ctx.db.patch(bill._id, { status: nextBillStatus, updatedAt: now });
    await recalculateClientBalanceWithBudget(
      ctx,
      bill.tenantId,
      bill.clientId,
      historyReadBudget,
    );
    await ctx.db.insert("events", {
      tenantId: payment.tenantId,
      type: "payment.status_changed",
      entity: "payments",
      entityId: args.id,
      actorId: user._id,
      clientId: payment.clientId,
      at: now,
      summary: `Collection status changed from approved to ${args.status}`,
    });
  },
});

/** Remove unapproved collection records selected by an administrator. */
export const removeMany = aggregateMutation({
  args: { ids: v.array(v.id("payments")) },
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx);
    canApprovePayments(user);
    if (!tenantId) throw new Error("No tenant assigned");

    const ids = [...new Set(args.ids)];
    if (ids.length === 0) return { removed: 0 };
    if (ids.length > 100)
      throw new Error("Select at most 100 collections to delete at once");

    // Validate the complete selection before any write. A stale approval or
    // foreign row must not turn a single request into a partial deletion.
    const payments = await Promise.all(ids.map((id) => ctx.db.get(id)));
    for (const payment of payments) {
      if (!payment || payment.tenantId !== tenantId) {
        throw new Error(
          "Collection not found in your tenant; refresh and retry",
        );
      }
      if (payment.status === "approved") {
        throw new Error(
          "Approved collections cannot be deleted; a financial reversal requires a separate workflow",
        );
      }
      if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
        throw new Error(
          "Collection contains an invalid financial amount; review the record before deletion",
        );
      }
      const [bill, client] = await Promise.all([
        ctx.db.get(payment.billId),
        ctx.db.get(payment.clientId),
      ]);
      if (
        !bill ||
        bill.tenantId !== tenantId ||
        bill.clientId !== payment.clientId ||
        bill.currency !== payment.currency ||
        !client ||
        client.tenantId !== tenantId
      ) {
        throw new Error(
          "Collection, bill, and client relationship is inconsistent; refresh and review the record",
        );
      }
      if (client.status === "archived") {
        throw new Error("Collections are unavailable for archived clients");
      }
    }

    const now = Date.now();
    for (const payment of payments) {
      if (!payment) continue;
      await ctx.db.delete(payment._id);
      await ctx.db.insert("events", {
        tenantId,
        type: "payment.deleted",
        entity: "payments",
        entityId: payment._id,
        clientId: payment.clientId,
        actorId: user._id,
        at: now,
        summary: `Deleted ${payment.status} ${payment.method} collection of ${payment.amount / 100} ${payment.currency} for bill ${payment.billId} (recorded by ${payment.collectedBy})`,
      });
    }
    return { removed: payments.length };
  },
});
