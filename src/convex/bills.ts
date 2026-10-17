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
  if (payments.some((payment) =>
    payment.tenantId !== bill.tenantId ||
    payment.clientId !== bill.clientId ||
    payment.currency !== bill.currency ||
    !Number.isSafeInteger(payment.amount) || payment.amount <= 0
  )) {
    throw new Error("Bill/payment relationship is inconsistent");
  }
}

export const list = query({
  args: {
    year: v.number(),
    month: v.number(),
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
    const withPaid = async (bills: Array<Doc<"bills">>) =>
      Promise.all(
        bills.map(async (b) => {
          const payments = await ctx.db
            .query("payments")
            .withIndex("by_bill", (q) => q.eq("billId", b._id))
            .collect();
          assertBillPaymentLinks(b, payments);
          const paidAmount = payments
            .filter((p) => p.status === "approved")
            .reduce((s, p) => s + p.amount, 0);
          const pendingAmount = payments
            .filter((p) => p.status === "pending")
            .reduce((s, p) => s + p.amount, 0);
          return { ...b, paidAmount, pendingAmount, dueAmount: Math.max(0, b.total - paidAmount) };
        }),
      );

    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!own || !tenantId || own.tenantId !== tenantId) return [];
      const bills = await ctx.db
        .query("bills")
        .withIndex("by_client_period", (q) =>
          q.eq("clientId", own._id).eq("year", args.year).eq("month", args.month),
        )
        .collect();
      return await withPaid(bills.filter((b) => b.status !== "void" && b.tenantId === tenantId));
    }

    if (!tenantId) return [];
    let bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .collect();
    // Convex caps query return arrays at 8192 elements. A long-lived tenant
    // keeps every voided bill as an audit line, so the "all statuses" view
    // eventually overflows and takes the whole page down. Void bills are not
    // actionable in this worklist (and remain visible per-period via History
    // and the bill-detail audit trail), so the unfiltered view returns only
    // live bills; the Status filter still narrows within them.
    if (!args.status) bills = bills.filter((b) => b.status !== "void");
    if (args.status) bills = bills.filter((b) => b.status === args.status);
    // Payment aggregation must NOT be one by_bill query per bill (N+1): on a
    // large tenant that exceeds the 4096-read function limit and takes the
    // whole Bills page down. Every returned row — including void bills
    // reached via the explicit Status=Void view, which can still carry
    // PENDING payments (voidBill only refuses approved ones) — is enriched
    // from two bulk index scans (approved + pending for the tenant) grouped
    // in memory by billId.
    const paymentRows = (
      await Promise.all(
        (["approved", "pending"] as const).map(async (status) =>
          ctx.db
            .query("payments")
            .withIndex("by_tenant_status", (q) =>
              q.eq("tenantId", tenantId).eq("status", status),
            )
            .collect(),
        ),
      )
    ).flat();
    const billsById = new Map(bills.map((bill) => [bill._id, bill]));
    for (const payment of paymentRows) {
      const bill = billsById.get(payment.billId);
      if (bill) assertBillPaymentLinks(bill, [payment]);
    }
    const byBill = aggregatePaymentsByBill(paymentRows);
    const enriched = bills.map((b) => {
      const agg = byBill.get(b._id) ?? { paidAmount: 0, pendingAmount: 0 };
      return { ...b, paidAmount: agg.paidAmount, pendingAmount: agg.pendingAmount, dueAmount: Math.max(0, b.total - agg.paidAmount) };
    });
    // Sensible default order: sequential bill number first (unnumbered at the
    // end), then most recent. (Sorting by total made scans unpredictable.)
    return enriched.sort(
      (a, b) =>
        (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) ||
        b._creationTime - a._creationTime,
    );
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
): Promise<{ myZones: string[]; zoneByClient: Map<string, string> | null }> {
  const assignments = await ctx.db
    .query("zoneStaffAssignments")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const myZones = [
    ...new Set(assignments.filter((a) => a.tenantId === tenantId).map((a) => a.zone)),
  ];
  if (myZones.length === 0) return { myZones, zoneByClient: null };

  const [cables, switches, cabinets] = await Promise.all([
    ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
    ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
    ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
  ]);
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
  return { myZones, zoneByClient };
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
): Promise<CollectCandidate[]> {
  // Only collectable statuses: open + partial (two bounded index scans).
  const billRows = (
    await Promise.all(
      (["open", "partial"] as const).map((status) =>
        ctx.db
          .query("bills")
          .withIndex("by_tenant_period_status", (q2) =>
            q2.eq("tenantId", tenantId).eq("year", year).eq("month", month).eq("status", status),
          )
          .collect(),
      ),
    )
  ).flat();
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
  return matched;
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
    if (!tenantId) return { zones: [] as string[], total: 0 };
    const zoneScope = await collectorZoneScope(ctx, tenantId, user._id);
    const matched = await collectCandidates(ctx, tenantId, args.year, args.month, zoneScope, args.q);
    return { zones: zoneScope.myZones, total: matched.length };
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
    const empty = { page: [] as CollectRow[], isDone: true, continueCursor: "0", total: 0, zones: [] as string[] };
    if (!tenantId) return empty;

    const zoneScope = await collectorZoneScope(ctx, tenantId, user._id);
    const matched = await collectCandidates(ctx, tenantId, args.year, args.month, zoneScope, args.q);

    const numItems = Math.min(Math.max(1, args.paginationOpts.numItems), 50);
    const cursorOffset = Math.max(0, Number.parseInt(args.paginationOpts.cursor ?? "0", 10) || 0);
    const pageStart = cursorOffset >= matched.length ? matched.length : cursorOffset;
    const page = matched.slice(pageStart, pageStart + numItems);

    // Enrich ONLY the returned page (client identity + live payment state)
    // so loading more stays cheap regardless of tenant size.
    const rows: CollectRow[] = await Promise.all(
      page.map(async ({ bill, zone }) => {
        const client = await ctx.db.get(bill.clientId);
        const payments = await ctx.db
          .query("payments")
          .withIndex("by_bill", (q) => q.eq("billId", bill._id))
          .collect();
        assertBillPaymentLinks(bill, payments);
        const paidAmount = payments
          .filter((p) => p.status === "approved")
          .reduce((s, p) => s + p.amount, 0);
        const pendingAmount = payments
          .filter((p) => p.status === "pending")
          .reduce((s, p) => s + p.amount, 0);
        return {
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
          client: client && client.tenantId === tenantId
            ? {
                _id: client._id,
                code: client.code,
                name: client.name,
                family: client.family,
                phone: client.phone,
              }
            : null,
          zone,
        };
      }),
    );

    const isDone = pageStart + page.length >= matched.length;
    return { page: rows, isDone, continueCursor: String(pageStart + page.length), total: matched.length, zones: zoneScope.myZones };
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

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", bill._id))
      .collect();
    assertBillPaymentLinks(bill, payments);
    const paidAmount = payments
      .filter((p) => p.status === "approved")
      .reduce((s, p) => s + p.amount, 0);
    const pendingAmount = payments
      .filter((p) => p.status === "pending")
      .reduce((s, p) => s + p.amount, 0);

    const settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", bill.tenantId))
      .unique();

    return {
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
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && (client.userId !== user._id || client.tenantId !== tenantId)) return [];
    if (
      user.role !== ROLES.CUSTOMER &&
      (client.tenantId !== tenantId || !isStaffRole(user.role))
    ) {
      return [];
    }
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .collect();
    const active = bills.filter((b) => b.status !== "void" && b.tenantId === client.tenantId);
    const out = await Promise.all(
      active.map(async (b) => {
        const payments = await ctx.db
          .query("payments")
          .withIndex("by_bill", (q) => q.eq("billId", b._id))
          .collect();
        assertBillPaymentLinks(b, payments);
        const paidAmount = payments
          .filter((p) => p.status === "approved")
          .reduce((s, p) => s + p.amount, 0);
        const pendingAmount = payments
          .filter((p) => p.status === "pending")
          .reduce((s, p) => s + p.amount, 0);
        return {
          _id: b._id,
          year: b.year,
          month: b.month,
          number: b.number,
          currency: b.currency,
          lines: b.lines,
          total: b.total,
          kwh: b.kwh,
          status: b.status,
          dueDate: b.dueDate,
          createdAt: b.createdAt,
          paidAmount,
          pendingAmount,
          dueAmount: Math.max(0, b.total - paidAmount),
        };
      }),
    );
    // Oldest first so "previous unpaid" logic reads naturally.
    return out.sort((a, b) => a.year - b.year || a.month - b.month);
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
    if (user.role === ROLES.CUSTOMER) return [];
    if (!tenantId) return [];
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const counts = new Map<string, { year: number; month: number; count: number }>();
    for (const b of bills) {
      const key = `${b.year}-${b.month}`;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { year: b.year, month: b.month, count: 1 });
    }
    return [...counts.values()].sort(
      (a, b) => b.year - a.year || b.month - a.month,
    );
  },
});

export const totalsByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    requireBillingPeriod(args.year, args.month);
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) return { total: 0, open: 0, paid: 0, count: 0 };
    if (!tenantId) return { total: 0, open: 0, paid: 0, count: 0 };
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .collect();
    const active = bills.filter((b) => b.status !== "void");
    return {
      total: active.reduce((s, b) => s + b.total, 0),
      open: active.filter((b) => b.status === "open").reduce((s, b) => s + b.total, 0),
      paid: active.filter((b) => b.status === "paid").reduce((s, b) => s + b.total, 0),
      count: active.length,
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
      const paidAmount = payments
        .filter((p) => p.status === "approved")
        .reduce((s, p) => s + p.amount, 0);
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

    const all = await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", bill.clientId))
      .collect();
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
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", b._id))
        .collect();
      if (payments.some((p) => p.status === "pending")) {
        throw new Error("Resolve pending collections before settling this bill period");
      }
      const paid = payments.filter((p) => p.status === "approved").reduce((s, p) => s + p.amount, 0);
      if (payments.some((p) =>
        p.status === "approved" &&
        (p.tenantId !== b.tenantId || p.clientId !== b.clientId || p.currency !== b.currency)
      )) {
        throw new Error("Payment, bill, and client relationship is inconsistent");
      }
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
      await recalculateClientBalance(ctx, bill.tenantId, bill.clientId);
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

/**
 * Overdue snapshot for the Bills screen header: how many open/partial bills
 * have passed their due date, and the oldest overdue date.
 */
export const overdueSummary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;
    const now = Date.now();
    const open = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "open"),
      )
      .collect();
    const partial = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "partial"),
      )
      .collect();
    const candidates = [...open, ...partial].filter((b) => b.dueDate !== undefined && b.dueDate < now);
    if (candidates.length === 0) return { count: 0, amount: 0 };
    const approved = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "approved"))
      .collect();
    const paidByBill = aggregatePaymentsByBill(approved);
    const summary = summarizeOverdueAgeing(candidates.map((bill) => ({
      status: bill.status,
      total: bill.total,
      dueDate: bill.dueDate,
      paidAmount: paidByBill.get(bill._id)?.paidAmount ?? 0,
    })), now);
    return { count: summary.count, amount: summary.amount };
  },
});

/**
 * Overdue ageing report (7/30/60+ day buckets) over every live bill of the
 * tenant. Reads are bounded by the payments index scans: only approved and
 * pending payments are fetched and aggregated in memory (rejected ones are
 * never part of a bill's balance).
 */
export const overdueAgeingSummary = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId || user.role === ROLES.CUSTOMER) return null;
    const now = Date.now();
    const open = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "open"),
      )
      .collect();
    const partial = await ctx.db
      .query("bills")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "partial"),
      )
      .collect();
    // Paid/void bills are excluded by the summarizer; only open/partial
    // balances can be overdue, so no scan of those statuses is needed.
    const candidates = [...open, ...partial];
    if (candidates.length === 0) {
      return { count: 0, currencies: [] };
    }
    const approved = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "approved"),
      )
      .collect();
    const pending = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "pending"),
      )
      .collect();
    const byBill = aggregatePaymentsByBill([...approved, ...pending]);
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
    return { count: currencies.reduce((count, entry) => count + entry.count, 0), currencies };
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

    // Fetch all bills for the 6-month window in one index scan per period.
    // Payments are matched in bulk (one tenant-wide approved scan, grouped by
    // billId in memory) instead of one by_bill query per bill — the N+1
    // pattern exceeded the 4096-read function limit on large tenants and
    // took the Overview page down with it.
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
        .collect();
      const active = bills.filter((b) => b.status !== "void");
      for (const b of active) billById.set(b._id, b);
      windowBills.push({ y: p.y, m: p.m, active });
    }
    const approved = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) =>
        q.eq("tenantId", tenantId).eq("status", "approved"),
      )
      .collect();
    const paidByBill = new Map<Id<"bills">, number>();
    const methodTotals = { cash: 0, transfer: 0 };
    const current = windowBills.find((w) => w.y === cur.y && w.m === cur.m);
    const currentIds = new Set((current?.active ?? []).map((b) => b._id));
    for (const pay of approved) {
      if (!billById.has(pay.billId)) continue;
      paidByBill.set(pay.billId, (paidByBill.get(pay.billId) ?? 0) + pay.amount);
      // Method split covers only the current period's bills (as before).
      if (currentIds.has(pay.billId)) methodTotals[pay.method] += pay.amount;
    }

    for (const w of windowBills) {
      let billed = 0;
      let collected = 0;
      for (const b of w.active) {
        billed += b.total;
        collected += paidByBill.get(b._id) ?? 0;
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

    return { trend, methodTotals, outcome };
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
    if (!tenantId || user.role === ROLES.CUSTOMER) return [];
    const expenses = await ctx.db
      .query("expenses")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const byCat = new Map<string, number>();
    // Category names are cached per distinct id — a per-expense ctx.db.get
    // would re-read the same category thousands of times.
    const catNames = new Map<Id<"expenseCategories">, string>();
    for (const x of expenses) {
      if (x.currency !== "USD") continue; // single-currency chart for comparability
      let name = catNames.get(x.categoryId);
      if (name === undefined) {
        name = (await ctx.db.get(x.categoryId))?.name ?? "Other";
        catNames.set(x.categoryId, name);
      }
      byCat.set(name, (byCat.get(name) ?? 0) + x.amount);
    }
    return [...byCat.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  },
});
