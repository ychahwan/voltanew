import { v } from "convex/values";
import { query, mutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { computeBillLines, type DraftLine } from "../lib/bill-math";
import {
  requireTenantId,
  requireUser,
  requireStaff,
  canManageSettings,
  canApprovePayments,
} from "./roles";
import { ROLES, type SwitchType } from "./schema";

// ── Queries ──────────────────────────────────────────────────────────────────

export const list = query({
  args: {
    year: v.number(),
    month: v.number(),
    status: v.optional(
      v.union(v.literal("draft"), v.literal("open"), v.literal("paid"), v.literal("void")),
    ),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!own) return [];
      const bills = await ctx.db
        .query("bills")
        .withIndex("by_client_period", (q) =>
          q.eq("clientId", own._id).eq("year", args.year).eq("month", args.month),
        )
        .collect();
      return bills.filter((b) => b.status !== "void");
    }

    if (!tenantId) return [];
    let bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant_period_status", (q) =>
        q.eq("tenantId", tenantId).eq("year", args.year).eq("month", args.month),
      )
      .collect();
    if (args.status) bills = bills.filter((b) => b.status === args.status);
    return bills.sort((a, b) => a.total - b.total || a._creationTime - b._creationTime);
  },
});

export const listForClient = query({
  args: { clientId: v.id("clients") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    const client = await ctx.db.get(args.clientId);
    if (!client) return [];
    if (user.role === ROLES.CUSTOMER && client.userId !== user._id) return [];
    if (
      user.role !== ROLES.CUSTOMER &&
      client.tenantId !== user.tenantId &&
      user.role !== ROLES.PLATFORM_ADMIN
    ) {
      return [];
    }
    return await ctx.db
      .query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", args.clientId))
      .order("desc")
      .collect();
  },
});

export const get = query({
  args: { id: v.id("bills") },
  handler: async (ctx, args) => {
    const { user } = await requireTenantId(ctx);
    const bill = await ctx.db.get(args.id);
    if (!bill) return null;
    if (user.role === ROLES.CUSTOMER) {
      const client = await ctx.db.get(bill.clientId);
      if (!client || client.userId !== user._id) return null;
      return bill;
    }
    if (bill.tenantId !== user.tenantId && user.role !== ROLES.PLATFORM_ADMIN) return null;
    return bill;
  },
});

export const totalsByPeriod = query({
  args: { year: v.number(), month: v.number() },
  handler: async (ctx, args) => {
    const { tenantId } = await requireTenantId(ctx);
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
      open: active.filter((b) => b.status === "open" || b.status === "draft").reduce((s, b) => s + b.total, 0),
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
 */
export async function generateBillsForPeriodCore(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
): Promise<{ created: number; skipped: number }> {
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  if (!settings) throw new Error("Tenant settings missing");

  const clients = await ctx.db
    .query("clients")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .collect();
  const activeClients = clients.filter((c) => c.status === "active");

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

    const draftLines: DraftLine[] = [];
    const clientCables = cables.filter(
      (c) => c.clientId === client._id && c.status === "active",
    );
    for (const cable of clientCables) {
      draftLines.push({
        key: `tv:${cable.code}`,
        label: `TV cable ${cable.code}`,
        unitPrice: cable.price ?? settings.defaultCablePrice,
        quantity: 1,
      });
    }

    const clientSwitches = switches.filter(
      (s) => s.clientId === client._id && s.status === "active",
    );
    for (const sw of clientSwitches) {
      const reading = readings.find((r) => r.switchId === sw._id);
      const typePrices = settings.switchTypePrices ?? {};
      const fixedPrice = sw.price ?? typePrices[sw.type as SwitchType] ?? 0;

      if (sw.billingMode === "consumption") {
        if (reading) {
          draftLines.push({
            key: `sw:${sw.code}:kwh`,
            label: `Electricity ${sw.code} (${reading.kwh} kWh)`,
            unitPrice: settings.kwhRate ?? 0,
            quantity: reading.kwh,
          });
        }
      } else {
        draftLines.push({
          key: `sw:${sw.code}:fixed`,
          label: `Electricity ${sw.code} (${sw.type})`,
          unitPrice: fixedPrice,
          quantity: 1,
        });
      }
    }

    const computed = computeBillLines({
      lines: draftLines,
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
    });

    const billId = await ctx.db.insert("bills", {
      tenantId,
      clientId: client._id,
      year,
      month,
      currency: settings.currency,
      lines: computed.lines,
      total: computed.total,
      kwh: computed.kwh ?? undefined,
      status: "open",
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
 * Generate bills for a period. For every active client:
 * - one line per active TV cable (per-cable price or settings default)
 * - one line per active fixed-mode switch (per-type price / per-switch override)
 * - electricity consumption line from the month's reading (kwh x rate)
 *   or the fixed kWh fee when the switch has no reading.
 * Idempotent: skips clients that already have an open/draft/paid bill for the period.
 */
export const generateForPeriod = mutation({
  args: {
    year: v.number(),
    month: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canManageSettings(user);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned");
    if (args.month < 1 || args.month > 12) throw new Error("Invalid month");
    return await generateBillsForPeriodCore(ctx, tenantId, args.year, args.month);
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

    const payments = await ctx.db
      .query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", args.id))
      .collect();
    if (payments.some((p) => p.status === "approved")) {
      throw new Error("Cannot void a bill with approved payments");
    }

    const client = await ctx.db.get(bill.clientId);
    if (client && bill.status !== "void") {
      await ctx.db.patch(client._id, {
        balanceDue: Math.max(0, client.balanceDue - bill.total),
      });
    }
    await ctx.db.patch(args.id, { status: "void", updatedAt: Date.now() });
    await logEvent(ctx, bill.tenantId, "bill.voided", "bills", args.id, bill.clientId, `Bill voided`);
  },
});
