import { v } from "convex/values";
import { query, mutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireTenantId, requireUser, requireStaff, canCollect, canApprovePayments } from "./roles";
import { ROLES, currencyValidator } from "./schema";

// ── Queries ──────────────────────────────────────────────────────────────────

export const list = query({
  args: {
    status: v.optional(
      v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    ),
    mine: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (user.role === ROLES.CUSTOMER) {
      const own = await ctx.db
        .query("clients")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!own) return [];
      const payments = await ctx.db
        .query("payments")
        .withIndex("by_client", (q) => q.eq("clientId", own._id))
        .collect();
      return payments.filter((p) => p.status !== "rejected").sort((a, b) => b.createdAt - a.createdAt);
    }

    if (!tenantId) return [];
    let payments = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId))
      .collect();
    if (args.status) payments = payments.filter((p) => p.status === args.status);
    if (args.mine) payments = payments.filter((p) => p.collectedBy === user._id);
    return payments.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const pendingCount = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) return 0;
    const pending = await ctx.db
      .query("payments")
      .withIndex("by_tenant_status", (q) => q.eq("tenantId", tenantId).eq("status", "pending"))
      .collect();
    return pending.length;
  },
});

// ── Mutations ────────────────────────────────────────────────────────────────

/** Collector records a collection against an open bill. */
export const record = mutation({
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
    if (bill.status !== "open" && bill.status !== "draft") {
      throw new Error(`Bill is ${bill.status}; only open bills can be collected`);
    }

    if (!Number.isInteger(args.amount) || args.amount <= 0) {
      throw new Error("Amount must be a positive integer of cents");
    }
    const alreadyPaid = await approvedAmountForBill(ctx, args.billId);
    if (alreadyPaid + args.amount > bill.total) {
      throw new Error(
        `Amount exceeds remaining due (${((bill.total - alreadyPaid) / 100).toFixed(2)})`,
      );
    }

    const paymentId = await ctx.db.insert("payments", {
      tenantId: bill.tenantId,
      billId: args.billId,
      clientId: bill.clientId,
      amount: args.amount,
      currency: bill.currency,
      method: args.method,
      note: args.note?.trim(),
      status: "pending",
      collectedBy: user._id,
      createdAt: Date.now(),
    });

    await ctx.db.insert("events", {
      tenantId: bill.tenantId,
      type: "payment.created",
      entity: "payments",
      entityId: paymentId,
      clientId: bill.clientId,
      at: Date.now(),
      summary: `Collection pending approval: ${args.amount / 100} ${bill.currency}`,
    });

    return paymentId;
  },
});

async function approvedAmountForBill(
  ctx: MutationCtx,
  billId: Id<"bills">,
): Promise<number> {
  const payments = await ctx.db
    .query("payments")
    .withIndex("by_bill", (q) => q.eq("billId", billId))
    .collect();
  return payments.filter((p) => p.status === "approved").reduce((s, p) => s + p.amount, 0);
}

/** Tenant admin approves a pending collection; bill flips to paid when fully covered. */
export const approve = mutation({
  args: { id: v.id("payments") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const payment = await ctx.db.get(args.id);
    if (!payment) throw new Error("Payment not found");
    await requireStaff(ctx, payment.tenantId);
    if (payment.status !== "pending") throw new Error(`Payment already ${payment.status}`);

    const bill = await ctx.db.get(payment.billId);
    if (!bill) throw new Error("Bill no longer exists");

    await ctx.db.patch(args.id, {
      status: "approved",
      reviewedBy: user._id,
      reviewedAt: Date.now(),
    });

    const paidSoFar = await approvedAmountForBill(ctx, payment.billId);
    if (paidSoFar >= bill.total && bill.status !== "paid") {
      await ctx.db.patch(bill._id, { status: "paid", updatedAt: Date.now() });
      const client = await ctx.db.get(bill.clientId);
      if (client) {
        await ctx.db.patch(client._id, {
          balanceDue: Math.max(0, client.balanceDue - bill.total),
        });
      }
    }

    await ctx.db.insert("events", {
      tenantId: payment.tenantId,
      type: "payment.approved",
      entity: "payments",
      entityId: args.id,
      clientId: payment.clientId,
      at: Date.now(),
      summary: `Collection approved: ${payment.amount / 100} ${payment.currency}`,
    });
  },
});

export const reject = mutation({
  args: { id: v.id("payments"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    canApprovePayments(user);
    const payment = await ctx.db.get(args.id);
    if (!payment) throw new Error("Payment not found");
    await requireStaff(ctx, payment.tenantId);
    if (payment.status !== "pending") throw new Error(`Payment already ${payment.status}`);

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
      clientId: payment.clientId,
      at: Date.now(),
      summary: `Collection rejected${args.reason ? `: ${args.reason}` : ""}`,
    });
  },
});
