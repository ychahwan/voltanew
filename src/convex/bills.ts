import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import {
  query,
  mutation,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { computeBillLines, aggregatePaymentsByBill } from "../lib/bill-math";
import { buildBillDraftLines } from "../lib/bill-draft";
import { summarizeOverdueAgeing } from "../lib/bill-status";
import { allocateBillNumber } from "./billNumbers";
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
  canApprovePayments,
  canCollect,
} from "./roles";
import { ROLES } from "./schema";
import {
  MAX_BALANCE_HISTORY_DOCUMENTS,
  recalculateClientBalance,
  recalculateClientBalanceWithBudget,
  type BalanceHistoryReadBudget,
} from "./clientBalance";
import { LIMITS } from "../lib/limits";

// ── Queries ──────────────────────────────────────────────────────────────────

function requireBillingPeriod(year: number, month: number): void {
  if (!Number.isInteger(year) || year < 1900 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Invalid billing period");
  }
}

function assertBillPaymentLinks(bill: Doc<"bills">, payments: readonly Doc<"payments">[]): void {
  if (!Number.isSafeInteger(bill.total) || bill.total < 0 || payments.some((payment) =>
    payment.tenantId !== bill.tenantId ||
    payment.clientId !== bill.clientId ||
    payment.currency !== bill.currency ||
    !Number.isSafeInteger(payment.amount) || payment.amount <= 0
  )) {
    throw new Error("Bill/payment relationship or financial amount is inconsistent");
  }
}

type EnrichedBillListRow = Doc<"bills"> & {
  paymentSummaryAvailable: boolean;
  paidAmount?: number;
  pendingAmount?: number;
  dueAmount?: number;
};

export const MAX_COLLECTOR_ASSIGNMENTS = 100;
export const MAX_COLLECTOR_TOPOLOGY_ROWS = 2_000;
export const MAX_COLLECTOR_BILLS_PER_STATUS = 1_000;
export const MAX_COLLECTOR_PAGE_PAYMENT_ROWS = 3_500;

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
  },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    const paginationOpts = {
      ...args.paginationOpts,
      numItems: Math.min(Math.max(1, args.paginationOpts.numItems), 25),
    };

    let page;
    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!own || !tenantId || own.tenantId !== tenantId) {
        return { page: [], isDone: true, continueCursor: "" };
      }
      let customerBills = ctx.db
        .query("bills")
        .withIndex("by_client_period", (q) =>
          q.eq("clientId", own._id).eq("year", args.year).eq("month", args.month),
        );
      if (args.status) {
        customerBills = customerBills.filter((q) => q.eq(q.field("status"), args.status));
      } else {
        customerBills = customerBills.filter((q) => q.neq(q.field("status"), "void"));
      }
      page = await customerBills.paginate(paginationOpts);
    } else {
      if (!tenantId) return { page: [], isDone: true, continueCursor: "" };
      let tenantBills = ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q) =>
          q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
        );
      if (args.status) {
        tenantBills = tenantBills.filter((q) => q.eq(q.field("status"), args.status));
      } else {
        // Preserve the historic worklist default: voided bills are discoverable
        // through History, while an explicit status filter can request them.
        tenantBills = tenantBills.filter((q) => q.neq(q.field("status"), "void"));
      }
      page = await tenantBills.paginate(paginationOpts);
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
      if (paymentBudgetExhausted) {
        enriched.push({ ...bill, paymentSummaryAvailable: false });
        continue;
      }
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .take(remainingPaymentRows + 1);
      if (payments.length > remainingPaymentRows) {
        paymentBudgetExhausted = true;
        enriched.push({ ...bill, paymentSummaryAvailable: false });
        continue;
      }
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(payments).get(bill._id)
        ?? { paidAmount: 0, pendingAmount: 0 };
      enriched.push({
        ...bill,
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
        (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) ||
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
 * Pagination token is a plain offset into the (deterministically sorted)
 * filtered array, recomputed from the same stable scan each call.
 */
/**
 * Shared scope for the collector worklist (listCollect + collectScope): the
 * caller's zone assignments in THIS tenant, and the client → zone map built
 * the same way as payments.list (client → cables/switches → cabinet.zone,
 * "first zoned cabinet wins", cables before switches). The map is built from
 * three tenant-wide scans only when a zone scope is actually in play.
 */
async function collectorZoneScope(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  userId: Id<"users">,
): Promise<
  | { available: true; myZones: string[]; zoneByClient: Map<string, string> | null }
  | { available: false }
> {
  const assignments = await ctx.db
    .query("zoneStaffAssignments")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_COLLECTOR_ASSIGNMENTS + 1);
  if (assignments.length > MAX_COLLECTOR_ASSIGNMENTS) return { available: false };
  const myZones = [
    ...new Set(assignments.filter((a) => a.tenantId === tenantId).map((a) => a.zone)),
  ];
  if (myZones.length === 0) return { available: true, myZones, zoneByClient: null };

  const [cables, switches, cabinets] = await Promise.all([
    ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
    ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
    ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(MAX_COLLECTOR_TOPOLOGY_ROWS + 1),
  ]);
  if (
    cables.length > MAX_COLLECTOR_TOPOLOGY_ROWS ||
    switches.length > MAX_COLLECTOR_TOPOLOGY_ROWS ||
    cabinets.length > MAX_COLLECTOR_TOPOLOGY_ROWS
  ) return { available: false };
  const cabById = new Map(cabinets.map((c) => [c._id, c]));
  const cabinetIdsByClient = new Map<string, Id<"cabinets">[]>();
  for (const cable of cables) {
    if (cable.tenantId !== tenantId) continue;
    const list = cabinetIdsByClient.get(cable.clientId) ?? [];
    list.push(cable.cabinetId);
    cabinetIdsByClient.set(cable.clientId, list);
  }
  for (const sw of switches) {
    if (sw.tenantId !== tenantId) continue;
    const list = cabinetIdsByClient.get(sw.clientId) ?? [];
    list.push(sw.cabinetId);
    cabinetIdsByClient.set(sw.clientId, list);
  }
  const zoneByClient = new Map<string, string>();
  for (const [clientId, cabinetIds] of cabinetIdsByClient) {
    for (const cabinetId of cabinetIds) {
      const cabinet = cabById.get(cabinetId);
      if (cabinet?.tenantId === tenantId && cabinet.zone) {
        zoneByClient.set(clientId, cabinet.zone);
        break;
      }
    }
  }
  return { available: true, myZones, zoneByClient };
}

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
  zoneScope: { myZones: string[]; zoneByClient: Map<string, string> | null },
  q: string | undefined,
): Promise<{ available: true; candidates: CollectCandidate[] } | { available: false }> {
  // Only collectable statuses: open + partial (two bounded index scans).
  const billRowsByStatus = await Promise.all(
    (["open", "partial"] as const).map((status) =>
      ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q2) =>
          q2.eq("tenantId", tenantId).eq("year", year).eq("month", month).eq("status", status),
        )
        .take(MAX_COLLECTOR_BILLS_PER_STATUS + 1),
    ),
  );
  if (billRowsByStatus.some((rows) => rows.length > MAX_COLLECTOR_BILLS_PER_STATUS)) {
    return { available: false };
  }
  const billRows = billRowsByStatus.flat();
  billRows.sort(
    (a, b) =>
      (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) ||
      b._creationTime - a._creationTime,
  );

  const needle = q?.trim().toLowerCase() ?? "";
  const parts = needle ? needle.split(/\s+/) : [];

  const matched: CollectCandidate[] = [];
  for (const bill of billRows) {
    if (zoneScope.zoneByClient) {
      const zone = zoneScope.zoneByClient.get(bill.clientId);
      if (!zone || !zoneScope.myZones.includes(zone)) continue;
    }
    if (parts.length > 0) {
      const client = await ctx.db.get(bill.clientId);
      if (!client || client.tenantId !== tenantId) continue;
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
    matched.push({ bill, zone: zoneScope.zoneByClient?.get(bill.clientId) });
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
    if (!tenantId) return { available: true as const, zones: [] as string[], total: 0 };
    const zoneScope = await collectorZoneScope(ctx, tenantId, user._id);
    if (!zoneScope.available) return { available: false as const, zones: [] as string[] };
    const result = await collectCandidates(ctx, tenantId, args.year, args.month, zoneScope, args.q);
    if (!result.available) return { available: false as const, zones: zoneScope.myZones };
    return { available: true as const, zones: zoneScope.myZones, total: result.candidates.length };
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
    const empty = { available: true as const, page: [] as CollectRow[], isDone: true, continueCursor: "0", total: 0, zones: [] as string[] };
    if (!tenantId) return empty;

    const zoneScope = await collectorZoneScope(ctx, tenantId, user._id);
    if (!zoneScope.available) {
      return { ...empty, available: false as const };
    }
    const result = await collectCandidates(ctx, tenantId, args.year, args.month, zoneScope, args.q);
    if (!result.available) {
      return { ...empty, available: false as const, zones: zoneScope.myZones };
    }
    const matched = result.candidates;

    const numItems = Math.min(Math.max(1, args.paginationOpts.numItems), 50);
    const cursorOffset = Math.max(0, Number.parseInt(args.paginationOpts.cursor ?? "0", 10) || 0);
    const pageStart = cursorOffset >= matched.length ? matched.length : cursorOffset;
    const page = matched.slice(pageStart, pageStart + numItems);

    // Enrich ONLY the returned page (client identity + live payment state)
    // so loading more stays cheap regardless of tenant size.
    const rows: CollectRow[] = [];
    let remainingPaymentRows = MAX_COLLECTOR_PAGE_PAYMENT_ROWS;
    for (const { bill, zone } of page) {
        const client = await ctx.db.get(bill.clientId);
        if (!client || client.tenantId !== tenantId) {
          return { ...empty, available: false as const, zones: zoneScope.myZones };
        }
        const payments = await ctx.db
          .query("payments")
          .withIndex("by_bill", (q) => q.eq("billId", bill._id))
          .take(remainingPaymentRows + 1);
        if (payments.length > remainingPaymentRows) {
          return { ...empty, available: false as const, zones: zoneScope.myZones };
        }
        remainingPaymentRows -= payments.length;
        assertBillPaymentLinks(bill, payments);
        const { paidAmount, pendingAmount } = aggregatePaymentsByBill(payments).get(bill._id)
          ?? { paidAmount: 0, pendingAmount: 0 };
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
          zone,
        });
    }

    const isDone = pageStart + page.length >= matched.length;
    return { available: true as const, page: rows, isDone, continueCursor: String(pageStart + page.length), total: matched.length, zones: zoneScope.myZones };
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
  zone: string | undefined;
};

export const listForClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role !== ROLES.CUSTOMER && !isStaffRole(user.role)) {
      throw new Error("Forbidden: bills are not available to this role");
    }
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && (client.userId !== user._id || client.tenantId !== tenantId)) return [];
    if (
      user.role !== ROLES.CUSTOMER &&
      client.tenantId !== tenantId
    ) {
      return [];
    }
    const rows = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .collect();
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
      if (client.userId !== user._id || client.tenantId !== tenantId) return null;
      return bill;
    }
    if (!tenantId || bill.tenantId !== tenantId || !isStaffRole(user.role)) return null;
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
      if (client.userId !== user._id || client.tenantId !== tenantId) return null;
    } else if (!tenantId || bill.tenantId !== tenantId || !isStaffRole(user.role)) {
      return null;
    }

    const MAX_BILL_DETAIL_PAYMENT_ROWS = MAX_BALANCE_HISTORY_DOCUMENTS;
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", bill._id))
      .take(MAX_BILL_DETAIL_PAYMENT_ROWS + 1);
    if (payments.length > MAX_BILL_DETAIL_PAYMENT_ROWS) return { available: false as const };
    assertBillPaymentLinks(bill, payments);
    const { paidAmount, pendingAmount } = aggregatePaymentsByBill(payments).get(bill._id)
      ?? { paidAmount: 0, pendingAmount: 0 };

    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", bill.tenantId))
      .unique();

    return {
      available: true as const,
      bill,
      client: client
        ? { _id: client._id, name: client.name, family: client.family, code: client.code, address: client.address, building: client.building, street: client.street }
        : null,
      settings: settings
        ? { currency: settings.currency, stationStatus: settings.stationStatus, billDueDays: settings.billDueDays }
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
    if (user.role === ROLES.CUSTOMER && (client.userId !== user._id || client.tenantId !== tenantId)) {
      return { available: true as const, bills: [] };
    }
    if (
      user.role !== ROLES.CUSTOMER &&
      (client.tenantId !== tenantId || !isStaffRole(user.role))
    ) {
      return { available: true as const, bills: [] };
    }
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .take(1_001);
    if (bills.length > 1_000) return { available: false as const };
    if (bills.some((bill) => bill.tenantId !== client.tenantId)) return { available: false as const };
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
      if (payments.length > remainingPaymentRows) return { available: false as const };
      remainingPaymentRows -= payments.length;
      assertBillPaymentLinks(bill, payments);
      const { paidAmount, pendingAmount } = aggregatePaymentsByBill(payments).get(bill._id)
        ?? { paidAmount: 0, pendingAmount: 0 };
      out.push({
        _id: bill._id,
        year: bill.year,
        month: bill.month,
        number: bill.number,
        currency: bill.currency,
        lines: bill.lines,
        total: bill.total,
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
    return { available: true as const, bills: out.sort((a, b) => a.year - b.year || a.month - b.month) };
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
    const MAX_BILLS_FOR_PERIOD_LIST = 8_000;
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_BILLS_FOR_PERIOD_LIST + 1);
    if (bills.length > MAX_BILLS_FOR_PERIOD_LIST) {
      return { available: false as const, periods: [] };
    }
    const counts = new Map<string, { year: number; month: number; count: number }>();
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
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .take(MAX_BILLS_FOR_PERIOD_TOTALS + 1);
    if (bills.length > MAX_BILLS_FOR_PERIOD_TOTALS) {
      return { available: false as const, totals: [] };
    }
    const active = bills.filter((b) => b.status !== "void");
    const byCurrency = new Map<string, { total: number; open: number; paid: number; count: number }>();
    for (const bill of active) {
      if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
        throw new Error("Period bill totals contain an invalid amount; review is required");
      }
      const totals = byCurrency.get(bill.currency) ?? { total: 0, open: 0, paid: 0, count: 0 };
      totals.total += bill.total;
      if (bill.status === "open") totals.open += bill.total;
      if (bill.status === "paid") totals.paid += bill.total;
      totals.count += 1;
      if (![totals.total, totals.open, totals.paid].every(Number.isSafeInteger)) {
        throw new Error(`Period bill totals exceed safe integer cents: ${bill.currency}`);
      }
      byCurrency.set(bill.currency, totals);
    }
    return {
      available: true as const,
      totals: [...byCurrency].map(([currency, totals]) => ({ currency, ...totals }))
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
) {
  await ctx.db.insert("events", {
    tenantId,
    type,
    entity,
    entityId,
    clientId,
    at: Date.now(),
    summary,
  });
}

/**
 * Core bill generation for one period (shared by the public mutation and seed).
 * Returns per-client totals and event ids for audit logging.
 *
 * `clientIds` (optional) restricts generation to a subset of the tenant's
 * clients — used by the bulk demo seeder to split 1000+ clients across
 * several transactions and stay under Convex's per-transaction op limits.
 */
/**
 * Generate bills for an explicit subset of clients, reading strictly per
 * client via the by_client indexes (clients → cables/switches → readings →
 * period bills). A 200-client chunk then costs a few thousand reads instead
 * of a full-tenant collect (~16k), safely inside per-transaction limits.
 * Mirrors generateBillsForPeriodCore's line composition exactly.
 */
async function generateForClientSubset(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
  clientIds: Id<"clients">[],
): Promise<{ created: number; skipped: number }> {
  if (clientIds.length === 0) return { created: 0, skipped: 0 };

  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (!settings) throw new Error("Tenant settings missing");

  let created = 0;
  let skipped = 0;

  for (const clientId of clientIds) {
    const client = await ctx.db.get(clientId);
    // Waived clients are exempt from billing entirely; suspended/archived too.
    if (!client || client.tenantId !== tenantId) continue;
    if (client.status !== "active" || isWaived(client)) continue;

    const cables = await ctx.db
      .query("tvCables")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .collect();
    const switches = await ctx.db
      .query("switches")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .collect();
    const readings = await ctx.db
      .query("readings")
      .withIndex("by_client", (q) => q.eq("clientId", clientId))
      .collect()
      .then((rs) => rs.filter((r) => r.year === year && r.month === month));

    const existing = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) =>
        q.eq("clientId", clientId).eq("year", year).eq("month", month),
      )
      .collect();
    if (existing.some((b) => b.status !== "void")) {
      skipped++;
      continue;
    }

    const draftLines = buildBillDraftLines(
      {
        cables: cables.filter((c) => c.status === "active"),
        switches: switches.filter((s) => s.status === "active"),
        readings,
      },
      settings,
    );

    // Lines are composed by the shared pure builder (lib/bill-draft.ts);
    // computeBillLines only adds VAT on top.
    const computed = computeBillLines({
      lines: draftLines,
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: settings.vatEnabled ? (settings.vatRatePercent ?? 0) : 0,
    });

    // A client with no billable items (no active cables, no fixed switches,
    // no consumption readings) gets no bill rather than an uncollectable $0.00 one.
    if (computed.total <= 0 || computed.lines.length === 0) {
      continue;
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
      currency: settings.currency,
      lines: computed.lines,
      total: computed.total,
      kwh: computed.kwh ?? undefined,
      status: "open",
      dueDate,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await ctx.db.patch(client._id, {
      balanceDue: client.balanceDue + computed.total,
    });

    await logEvent(
      ctx,
      tenantId,
      "bill.created",
      "bills",
      billId,
      clientId,
      `Bill for ${month}/${year}: ${(computed.total / 100).toFixed(2)} ${settings.currency}`,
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
  clientIds?: Id<"clients">[],
): Promise<{ created: number; skipped: number }> {
  requireBillingPeriod(year, month);
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (!settings) throw new Error("Tenant settings missing");

  // Optional subset (chunked regeneration / bulk seeding): read strictly
  // per-client via the by_client indexes — full tenant collects of clients +
  // cables + switches + readings sit right at the per-transaction read limit
  // on large datasets (~4k docs each), which makes individual chunks silently
  // abort and the whole mutation roll back.
  if (clientIds) {
    return await generateForClientSubset(ctx, tenantId, year, month, clientIds);
  }

  const clients = await ctx.db
    .query("clients")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  // Waived clients are exempt from billing entirely; suspended/archived too.
  const activeClients = clients.filter((c) => c.status === "active" && !isWaived(c));

  const cables = await ctx.db
    .query("tvCables")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  const switches = await ctx.db
    .query("switches")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  const readings = await ctx.db
    .query("readings")
    .withIndex("by_tenant_period", (q) =>
      q.eq("tenantId", tenantId).eq("year", year).eq("month", month),
    )
    .collect();

  let created = 0;
  let skipped = 0;

  for (const client of activeClients) {
    const existing = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) =>
        q.eq("clientId", client._id).eq("year", year).eq("month", month),
      )
      .collect();
    if (existing.some((b) => b.status !== "void")) {
      skipped++;
      continue;
    }

    const draftLines = buildBillDraftLines(
      {
        cables: cables.filter((c) => c.clientId === client._id && c.status === "active"),
        switches: switches.filter((s) => s.clientId === client._id && s.status === "active"),
        readings: readings.filter((r) => r.clientId === client._id),
      },
      settings,
    );

    // Lines are composed by the shared pure builder (lib/bill-draft.ts);
    // computeBillLines only adds VAT on top.
    const computed = computeBillLines({
      lines: draftLines,
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: settings.vatEnabled ? (settings.vatRatePercent ?? 0) : 0,
    });

    // A client with no billable items (no active cables, no fixed switches,
    // no consumption readings) gets no bill rather than an uncollectable $0.00 one.
    if (computed.total <= 0 || computed.lines.length === 0) {
      continue;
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
      clientId: client._id,
      year,
      month,
      number,
      currency: settings.currency,
      lines: computed.lines,
      total: computed.total,
      kwh: computed.kwh ?? undefined,
      status: "open",
      dueDate,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await ctx.db.patch(client._id, {
      balanceDue: client.balanceDue + computed.total,
    });

    await logEvent(
      ctx,
    tenantId,
      "bill.created",
      "bills",
      billId,
      client._id,
      `Bill for ${month}/${year}: ${(computed.total / 100).toFixed(2)} ${settings.currency}`,
    );
    created++;
  }

  return { created, skipped };
}

/**
 * Generate one bounded batch of bills for a period. The authenticated caller
 * supplies at most 200 client IDs; foreign-tenant and non-billable clients are
 * ignored by the shared core. Repeated batches are safe: clients that already
 * have a non-void bill for the period are skipped.
 */
export const generateForPeriod = mutation({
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
    if (args.clientIds.length > LIMITS.billGenerationClientBatchSize) {
      throw new Error(`Generate at most ${LIMITS.billGenerationClientBatchSize} clients per batch`);
    }
    const clientIds = [...new Set(args.clientIds)];
    return await generateBillsForPeriodCore(ctx, tenantId, args.year, args.month, clientIds);
  },
});

/** Internal: generate bills without permission checks (demo seeding). */
export const generateForPeriodInternal = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    year: v.number(),
    month: v.number(),
  },
  handler: async (ctx, args) => {
    return await generateBillsForPeriodCore(ctx, args.tenantId, args.year, args.month);
  },
});

/**
 * Internal: generate bills for an explicit subset of the tenant's clients —
 * the bulk demo seeder splits 1000+ clients into ~200-client transactions to
 * stay under per-transaction op limits.
 */
export const generateForPeriodChunk = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    year: v.number(),
    month: v.number(),
    clientIds: v.array(v.id("clients")),
  },
  handler: async (ctx, args) => {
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
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "paid"))
      .collect();
    // 'paid' is only a seed for the scan; what matters is covering all bills,
    // so also fetch the other statuses and merge.
    const voidBills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "void"))
      .collect();
    const openBills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "open"))
      .collect();
    const all = [...bills, ...voidBills, ...openBills];
    const used = new Set(all.map((b) => b.year * 100 + b.month));
    const now = new Date();
    for (let offset = 0; offset <= 24; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const key = d.getFullYear() * 100 + (d.getMonth() + 1);
      if (!used.has(key)) {
        return { year: d.getFullYear(), month: d.getMonth() + 1 };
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
    for (const rawId of args.ids.slice(0, 20)) {
      const id = ctx.db.normalizeId("bills", rawId);
      if (!id) continue;
      const bill = await ctx.db.get(id);
      if (!bill) continue;
      const client = await ctx.db.get(bill.clientId);
      if (!client || client.tenantId !== bill.tenantId) continue;
      if (user.role === ROLES.CUSTOMER) {
        if (client.userId !== user._id || client.tenantId !== tenantId) continue;
      } else if (!tenantId || bill.tenantId !== tenantId) {
        continue;
      }
      const settings = await ctx.db
        .query("settings")
        .withIndex("by_tenant", (q) => q.eq("tenantId", bill.tenantId))
        .unique();
      const tenant = await ctx.db.get(bill.tenantId);
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", bill._id))
        .collect();
      assertBillPaymentLinks(bill, payments);
      const paidAmount = aggregatePaymentsByBill(payments).get(bill._id)?.paidAmount ?? 0;
      out.push({
        _id: bill._id,
        year: bill.year,
        month: bill.month,
        number: bill.number,
        currency: bill.currency,
        lines: bill.lines,
        total: bill.total,
        kwh: bill.kwh,
        status: bill.status,
        dueDate: bill.dueDate,
        paidAmount,
        dueAmount: Math.max(0, bill.total - paidAmount),
        client: client
          ? {
              name: client.name,
              family: client.family,
              code: client.code,
              address: client.address,
              building: client.building,
              street: client.street,
            }
          : null,
        tenantName: tenant?.name ?? "Volta",
        stationStatus: settings?.stationStatus ?? null,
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
export const settlePrevious = mutation({
  args: { billId: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // tenant admin / platform admin only
    const bill = await ctx.db.get(args.billId);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    const billClient = await ctx.db.get(bill.clientId);
    if (!billClient || billClient.tenantId !== bill.tenantId) {
      throw new Error("Bill/client relationship is inconsistent");
    }

    const MAX_SETTLEMENT_BILLS = 1_000;
    const all = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", bill.clientId))
      .take(MAX_SETTLEMENT_BILLS + 1);
    if (all.length > MAX_SETTLEMENT_BILLS) {
      throw new Error("This client's bill history exceeds the safe one-operation limit for office settlement");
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
      if (b.year > bill.year || (b.year === bill.year && b.month > bill.month)) continue;
      const paymentRows = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", b._id))
        .take(historyReadBudget.remaining + 1);
      if (paymentRows.length > historyReadBudget.remaining) {
        throw new Error("This client's bill/payment history exceeds the safe office settlement read budget");
      }
      historyReadBudget.remaining -= paymentRows.length;
      const payments = paymentRows;
      assertBillPaymentLinks(b, payments);
      if (payments.some((p) => p.status === "pending")) {
        throw new Error("Resolve pending collections before settling this bill period");
      }
      const paid = aggregatePaymentsByBill(payments).get(b._id)?.paidAmount ?? 0;
      if (paid >= b.total) continue; // already settled
      targets.push({ bill: b, paid, due: b.total - paid });
    }
    targets.sort((a, b) => a.bill.year - b.bill.year || a.bill.month - b.bill.month);

    if (targets.length === 0) throw new Error("Nothing to settle — this bill is already paid");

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
      await recalculateClientBalanceWithBudget(ctx, bill.tenantId, bill.clientId, historyReadBudget);
    }

    return { settled, count: settled.length };
  },
});

export const voidBill = mutation({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // admin-only
    const bill = await ctx.db.get(args.id);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);
    const client = await ctx.db.get(bill.clientId);
    if (!client || client.tenantId !== bill.tenantId) {
      throw new Error("Bill/client relationship is inconsistent");
    }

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
    await logEvent(ctx, bill.tenantId, "bill.voided", "bills", args.id, bill.clientId, `Bill voided`);
  },
});

/**
 * Permanently delete a single bill. Only allowed when the bill has NO
 * payments at all — money movements must stay in the audit trail, so anything
 * collected must be voided (or overridden) instead of deleted.
 * Tenant admins can delete their tenants' bills; platform admins too.
 * The client's balanceDue is recalculated afterwards.
 */
export const deleteBill = mutation({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user); // tenant admin / platform admin only
    const bill = await ctx.db.get(args.id);
    if (!bill) throw new Error("Bill not found");
    await requireStaff(ctx, bill.tenantId);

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
export const voidAllForPeriod = mutation({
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
    if (args.maxBills !== undefined && (!Number.isSafeInteger(args.maxBills) || args.maxBills < 1)) {
      throw new Error("Invalid bulk void page size");
    }

    const cap = Math.min(Math.max(args.maxBills ?? 25, 1), 50);
    const now = Date.now();
    const pass = args.pass ?? "open";
    const page = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month).eq("status", pass),
      )
      .paginate({ numItems: cap, cursor: args.cursor ?? null });
    const candidates = page.page;

    const affectedClients = new Set<Id<"clients">>();
    let voided = 0;
    let skippedWithPayments = 0;
    for (const b of candidates) {
      const client = await ctx.db.get(b.clientId);
      if (!client || client.tenantId !== tenantId) {
        throw new Error("Bill/client relationship is inconsistent");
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
        ctx, b.tenantId, "bill.voided", "bills", b._id, b.clientId,
        `Bill voided (bulk void all for ${args.month}/${args.year})`,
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
      await recalculateClientBalanceWithBudget(ctx, tenantId, clientId, historyReadBudget);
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
            q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month).eq("status", "partial"),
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
export const overrideStatus = mutation({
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
    if (bill.status === "void") throw new Error("Cannot change a voided bill");
    if (!Number.isSafeInteger(bill.total) || bill.total <= 0) {
      throw new Error("Bill total must be positive safe integer cents");
    }
    if (args.note && args.note.length > LIMITS.shortText) {
      throw new Error("Override note is too long");
    }
    if (args.status === "partial") {
      if (args.collected === undefined || !Number.isSafeInteger(args.collected) || args.collected <= 0) {
        throw new Error("Collected amount must be a positive safe integer of cents");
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
      .collect();
    if (payments.some((p) =>
      p.tenantId !== bill.tenantId || p.clientId !== bill.clientId || p.currency !== bill.currency ||
      !Number.isSafeInteger(p.amount) || p.amount <= 0
    )) {
      throw new Error("Payment, bill, and client relationship is inconsistent");
    }
    const adjustmentPayments = payments.filter(
      (p) => p.status === "approved" && p.note === OFFICE_ADJUSTMENT_NOTE,
    );

    // ── Undo: back to open ────────────────────────────────────────────────
    if (args.status === "open") {
      // Remove adjustment payments this override machinery created.
      for (const p of adjustmentPayments) {
        await ctx.db.patch(p._id, { status: "rejected", reviewedBy: user._id, reviewedAt: now });
      }
      await ctx.db.patch(args.id, { status: "open", updatedAt: now });
      await recalcClientBalance(ctx, bill.tenantId, bill.clientId);
      await logEvent(
        ctx, bill.tenantId, "bill.status_override", "bills", args.id, bill.clientId,
        `Status set back to OPEN by office${args.note ? `: ${args.note}` : ""}`,
      );
      return { status: "open" };
    }

    const targetCollected =
      args.status === "paid" ? bill.total : (args.collected as number);
    const realApproved = payments.filter((p) =>
      p.status === "approved" && p.note !== OFFICE_ADJUSTMENT_NOTE,
    );
    const realApprovedAmount = realApproved.reduce((sum, p) => sum + p.amount, 0);
    if (!Number.isSafeInteger(realApprovedAmount) || realApprovedAmount > targetCollected) {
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
      await ctx.db.patch(id as Id<"payments">, {
        status: "approved",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      await logEvent(
        ctx, bill.tenantId, "payment.approved", "payments", id as Id<"payments">, bill.clientId,
        `Approved by status override`,
      );
    }
    for (const id of plan.rejectIds) {
      await ctx.db.patch(id as Id<"payments">, {
        status: "rejected",
        reviewedBy: user._id,
        reviewedAt: now,
      });
      await logEvent(
        ctx, bill.tenantId, "payment.rejected", "payments", id as Id<"payments">, bill.clientId,
        `Auto-rejected by status override`,
      );
    }
    for (const t of plan.trim) {
      await ctx.db.patch(t.id as Id<"payments">, { amount: t.newAmount });
      await logEvent(
        ctx, bill.tenantId, "payment.adjusted", "payments", t.id as Id<"payments">, bill.clientId,
        `Office adjustment trimmed to ${(t.newAmount / 100).toFixed(2)} ${bill.currency} by status override`,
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
      ctx, bill.tenantId, "bill.status_override", "bills", args.id, bill.clientId,
      args.status === "paid"
        ? `Marked PAID by office${args.note ? `: ${args.note}` : ""}`
        : `Marked PARTIALLY PAID by office: ${(targetCollected / 100).toFixed(2)} of ${(bill.total / 100).toFixed(2)} ${bill.currency}`,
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

type OverdueAgeingResult =
  | { available: true; count: number; currencies: Array<{ currency: string; count: number; amount: number; buckets: ReturnType<typeof summarizeOverdueAgeing>["buckets"] }> }
  | { available: false; count: 0; currencies: [] };

async function summarizeTenantOverdueAgeing(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  now: number,
): Promise<OverdueAgeingResult> {
  const [open, partial] = await Promise.all([
    ctx.db.query("bills")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "open"))
      .take(MAX_OVERDUE_BILLS_PER_STATUS + 1),
    ctx.db.query("bills")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "partial"))
      .take(MAX_OVERDUE_BILLS_PER_STATUS + 1),
  ]);
  if (
    open.length > MAX_OVERDUE_BILLS_PER_STATUS ||
    partial.length > MAX_OVERDUE_BILLS_PER_STATUS
  ) {
    return { available: false, count: 0, currencies: [] };
  }

  const candidates = [...open, ...partial].filter(
    (bill) => bill.tenantId === tenantId && bill.dueDate !== undefined && bill.dueDate < now,
  );
  if (candidates.length === 0) return { available: true, count: 0, currencies: [] };

  const MAX_OVERDUE_PAYMENT_ROWS_PER_STATUS = MAX_OVERDUE_PAYMENT_ROWS / 2;
  const [approved, pending] = await Promise.all([
    ctx.db.query("payments")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "approved"))
      .take(MAX_OVERDUE_PAYMENT_ROWS_PER_STATUS + 1),
    ctx.db.query("payments")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "pending"))
      .take(MAX_OVERDUE_PAYMENT_ROWS_PER_STATUS + 1),
  ]);
  if (
    approved.length > MAX_OVERDUE_PAYMENT_ROWS_PER_STATUS ||
    pending.length > MAX_OVERDUE_PAYMENT_ROWS_PER_STATUS ||
    approved.length + pending.length > MAX_OVERDUE_PAYMENT_ROWS
  ) {
    return { available: false, count: 0, currencies: [] };
  }

  const candidateById = new Map(candidates.map((bill) => [bill._id, bill]));
  const relatedPayments = [...approved, ...pending].filter((payment) => {
    const bill = candidateById.get(payment.billId);
    if (!bill) return false;
    assertBillPaymentLinks(bill, [payment]);
    return true;
  });
  const byBill = aggregatePaymentsByBill(relatedPayments);
  const currencies = (["USD", "LBP"] as const).flatMap((currency) => {
    const ageingInput = candidates.filter((bill) => bill.currency === currency).map((bill) => {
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
 * tenant. Bill and payment history reads have explicit shared bounds. If the
 * source cannot be fully verified within those bounds, return unavailable
 * instead of a partial receivables summary.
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
 * Sums are integer cents; customers are denied (staff-only data).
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

    // Keep the complete snapshot within Convex's transaction read budget.
    // These values are exact only when every source row is available; never
    // expose partial chart totals when a tenant exceeds either bound.
    const MAX_ANALYTICS_BILLS_PER_PERIOD = 250;
    const MAX_ANALYTICS_APPROVED_PAYMENTS = 1_500;
    const unavailable = (reason: "history_limit" | "mixed_currencies" | "invalid_financial_data") => ({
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
    const windowBills: Array<{ y: number; m: number; active: Doc<"bills">[] }> = [];
    const billById = new Map<Id<"bills">, Doc<"bills">>();
    for (const p of periods) {
      const bills = await ctx.db
        .query("bills")
        .withIndex("by_tenant_period_status", (q) =>
          q.eq("tenantId", tenantId).eq("year", p.y).eq("month", p.m),
        )
        .take(MAX_ANALYTICS_BILLS_PER_PERIOD + 1);
      if (bills.length > MAX_ANALYTICS_BILLS_PER_PERIOD) return unavailable("history_limit");
      const active = bills.filter((b) => b.status !== "void");
      if (active.some((bill) => !Number.isSafeInteger(bill.total) || bill.total < 0)) {
        return unavailable("invalid_financial_data");
      }
      for (const b of active) billById.set(b._id, b);
      windowBills.push({ y: p.y, m: p.m, active });
    }
    const currencies = new Set([...billById.values()].map((bill) => bill.currency));
    if (currencies.size > 1) return unavailable("mixed_currencies");

    const approved = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "approved"),
      )
      .take(MAX_ANALYTICS_APPROVED_PAYMENTS + 1);
    if (approved.length > MAX_ANALYTICS_APPROVED_PAYMENTS) return unavailable("history_limit");
    const paidByBill = new Map<Id<"bills">, number>();
    const methodTotals = { cash: 0, transfer: 0 };
    const current = windowBills.find((w) => w.y === cur.y && w.m === cur.m);
    const currentIds = new Set((current?.active ?? []).map((b) => b._id));
    for (const pay of approved) {
      const bill = billById.get(pay.billId);
      if (!bill) continue;
      if (
        pay.tenantId !== bill.tenantId || pay.clientId !== bill.clientId ||
        pay.currency !== bill.currency || !Number.isSafeInteger(pay.amount) || pay.amount <= 0
      ) return unavailable("invalid_financial_data");
      const paid = (paidByBill.get(pay.billId) ?? 0) + pay.amount;
      if (!Number.isSafeInteger(paid) || paid > bill.total) {
        return unavailable("invalid_financial_data");
      }
      paidByBill.set(pay.billId, paid);
      // Method split covers only the current period's bills (as before).
      if (currentIds.has(pay.billId)) {
        methodTotals[pay.method] += pay.amount;
        if (!Number.isSafeInteger(methodTotals[pay.method])) return unavailable("invalid_financial_data");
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

    return { available: true as const, trend, methodTotals, outcome };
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
    const MAX_EXPENSE_ROWS = 1_500;
    const expenses = await ctx.db
      .query("expenses")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_EXPENSE_ROWS + 1);
    if (expenses.length > MAX_EXPENSE_ROWS) {
      return { available: false as const, reason: "history_limit" as const, categories: [] };
    }

    const byCat = new Map<string, number>();
    const catNames = new Map<Id<"expenseCategories">, string>();
    for (const x of expenses) {
      if (x.currency !== "USD") continue; // single-currency chart for comparability
      if (!Number.isSafeInteger(x.amount) || x.amount <= 0) {
        return { available: false as const, reason: "invalid_data" as const, categories: [] };
      }
      let name = catNames.get(x.categoryId);
      if (name === undefined) {
        const category = await ctx.db.get(x.categoryId);
        if (!category || category.tenantId !== tenantId) {
          return { available: false as const, reason: "invalid_data" as const, categories: [] };
        }
        name = category.name;
        catNames.set(x.categoryId, name);
      }
      const total = (byCat.get(name) ?? 0) + x.amount;
      if (!Number.isSafeInteger(total)) {
        return { available: false as const, reason: "invalid_data" as const, categories: [] };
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
