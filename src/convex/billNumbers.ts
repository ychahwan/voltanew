import { v } from "convex/values";
import {
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantAdmin, requireTenantId, canManageSettings } from "./roles";
import {
  mutation,
  internalMutation,
} from "./overviewAggregates";

export const billNumberCounterKey = (tenantId: Id<"tenants">) =>
  `${tenantId}:bill_number`;

// Backfilling is one transaction so the legacy duplicate check and the
// chronological assignment see the same snapshot. Never collect an unbounded
// tenant history or start a partial backfill without a resumable protocol.
export const MAX_ATOMIC_NUMBER_BACKFILL_BILLS = 500;

/**
 * Atomically reserve the next sequential bill number for a tenant.
 *
 * The mutation reads the counter and the highest existing tenant bill number.
 * Convex transaction conflicts cause concurrent allocations to retry against
 * the current values. Historical bills may predate the counter, so creating a
 * counter at 1 without inspecting those bills could duplicate a number.
 */
export async function allocateBillNumber(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
): Promise<number> {
  const key = billNumberCounterKey(tenantId);
  const counter = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  const highestNumberedBill = await ctx.db
    .query("bills")
    .withIndex("by_tenant_number", (q) => q.eq("tenantId", tenantId))
    .order("desc")
    .first();
  const existingMax = highestNumberedBill?.number ?? 0;
  if (
    !Number.isSafeInteger(existingMax) || existingMax < 0 ||
    (counter && (!Number.isSafeInteger(counter.value) || counter.value < 0))
  ) {
    throw new Error("Bill number history is invalid; numbering requires review");
  }
  const next = Math.max(existingMax, counter?.value ?? 0) + 1;
  if (!Number.isSafeInteger(next)) {
    throw new Error("Bill number sequence exceeds safe integer range");
  }

  if (!counter) {
    await ctx.db.insert("counters", { key, value: next });
    return next;
  }
  await ctx.db.patch(counter._id, { value: next });
  return next;
}

/** Sync the counter to at least `maxExisting` (used by the backfill). */
async function bumpCounterTo(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  maxExisting: number,
) {
  const key = billNumberCounterKey(tenantId);
  const counter = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  if (!counter) {
    await ctx.db.insert("counters", { key, value: maxExisting });
    return;
  }
  if (maxExisting > counter.value) {
    await ctx.db.patch(counter._id, { value: maxExisting });
  }
}

/** Validate legacy numbering before a backfill can write new numbers. */
async function startingBackfillNumber(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  bills: readonly Doc<"bills">[],
  missingCount: number,
): Promise<number> {
  const seen = new Set<number>();
  let maxExisting = 0;
  for (const bill of bills) {
    if (bill.number === undefined) continue;
    if (!Number.isSafeInteger(bill.number) || bill.number < 1 || seen.has(bill.number)) {
      throw new Error("Existing bill numbers require review before backfill");
    }
    seen.add(bill.number);
    maxExisting = Math.max(maxExisting, bill.number);
  }
  const counter = await ctx.db
    .query("counters")
    .withIndex("by_key", (q) => q.eq("key", billNumberCounterKey(tenantId)))
    .unique();
  if (counter && (!Number.isSafeInteger(counter.value) || counter.value < 0)) {
    throw new Error("Bill number counter requires review before backfill");
  }
  const start = Math.max(maxExisting, counter?.value ?? 0);
  if (!Number.isSafeInteger(start + missingCount)) {
    throw new Error("Bill number sequence exceeds safe integer range");
  }
  return start;
}

/**
 * Numbering status for the settings/bills UI: how many bills exist, how many
 * still lack a number, and where the sequence currently stands.
 */
export const numberingStatus = query({
  args: {},
  handler: async (ctx) => {
    const { tenantId, user } = await requireTenantId(ctx);
    if (!tenantId) return null;
    canManageSettings(user);

    const sampledBills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1);
    const largeHistory = sampledBills.length > MAX_ATOMIC_NUMBER_BACKFILL_BILLS;
    const bills = largeHistory ? [] : sampledBills;
    const hasMissing = largeHistory
      ? Boolean(await ctx.db
        .query("bills")
        .withIndex("by_tenant_number", (q) => q.eq("tenantId", tenantId).eq("number", undefined))
        .first())
      : bills.some((bill) => bill.number === undefined);
    const unnumbered = bills.filter((b) => b.number === undefined).length;
    const highestNumberedBill = await ctx.db
      .query("bills")
      .withIndex("by_tenant_number", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .first();
    const maxNumber = highestNumberedBill?.number ?? 0;
    const counter = await ctx.db
      .query("counters")
      .withIndex("by_key", (q) =>
        q.eq("key", billNumberCounterKey(tenantId)),
      )
      .unique();
    const seen = new Set<number>();
    const invalidBillNumbers = bills.some((bill) => {
      if (bill.number === undefined) return false;
      if (!Number.isSafeInteger(bill.number) || bill.number < 1 || seen.has(bill.number)) return true;
      seen.add(bill.number);
      return false;
    });
    const nextNumber = Math.max(maxNumber, counter?.value ?? 0) + 1;
    const invalidSequence = invalidBillNumbers ||
      !Number.isSafeInteger(maxNumber) || maxNumber < 0 ||
      (counter !== null && (!Number.isSafeInteger(counter.value) || counter.value < 0)) ||
      !Number.isSafeInteger(nextNumber);
    const reviewReason = invalidSequence ? "invalid_sequence" : largeHistory ? "large_history" : null;
    return {
      totalBills: largeHistory ? null : bills.length,
      numbered: largeHistory ? null : bills.length - unnumbered,
      unnumbered: largeHistory ? null : unnumbered,
      hasMissing,
      requiresManualReview: reviewReason !== null,
      reviewReason,
      maxNumber,
      nextNumber: invalidSequence ? null : nextNumber,
    };
  },
});

/**
 * Assign sequential numbers to every bill of the tenant that doesn't have one
 * yet (e.g. bills generated before this feature existed), in chronological
 * order (period, then creation time). Returns the number of bills updated so
 * the UI can toast it. Idempotent — running it twice changes nothing.
 */
export const assignMissingNumbers = mutation({
  args: {},
  handler: async (ctx) => {
    await requireTenantAdmin(ctx);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .take(MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1);
    if (bills.length > MAX_ATOMIC_NUMBER_BACKFILL_BILLS) {
      throw new Error("Bill history is too large for atomic numbering; manual review is required");
    }

    // Keep existing numbers; only fill the holes in chronological order.
    const missing = bills
      .filter((b) => b.number === undefined)
      .sort(
        (a, b) =>
          a.year - b.year ||
          a.month - b.month ||
          a.createdAt - b.createdAt,
      );
    if (missing.length === 0) {
      await backfillDueDates(ctx, tenantId, bills);
      return { assigned: 0 };
    }

    let n = await startingBackfillNumber(ctx, tenantId, bills, missing.length);
    // Backfill due dates while we're here (older bills predate the field).
    await backfillDueDates(ctx, tenantId, bills);
    const now = Date.now();
    for (const b of missing) {
      n += 1;
      await ctx.db.patch(b._id, { number: n, updatedAt: now });
    }
    await bumpCounterTo(ctx, tenantId, n);
    return { assigned: missing.length };
  },
});

/**
 * Stamp a due date on bills created before the field existed, using the
 * tenant's current billDueDays setting (default 20). Idempotent.
 */
async function backfillDueDates(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  bills: Array<Doc<"bills">>,
) {
  const missingDue = bills.filter((b) => b.dueDate === undefined);
  if (missingDue.length === 0) return;
  const settings = await ctx.db
    .query("settings")
    .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
    .unique();
  const dueDays = settings?.billDueDays ?? 20;
  const now = Date.now();
  for (const b of missingDue) {
    await ctx.db.patch(b._id, {
      dueDate: new Date(b.year, b.month, 1).getTime() + dueDays * 86_400_000,
      updatedAt: now,
    });
  }
}

/** Internal variant (demo/seed tooling): backfill numbers for one tenant. */
export const assignMissingNumbersInternal = internalMutation({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .take(MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1);
    if (bills.length > MAX_ATOMIC_NUMBER_BACKFILL_BILLS) {
      throw new Error("Bill history is too large for atomic numbering; manual review is required");
    }
    const missing = bills
      .filter((b) => b.number === undefined)
      .sort(
        (a, b) =>
          a.year - b.year || a.month - b.month || a.createdAt - b.createdAt,
      );
    if (missing.length === 0) {
      await backfillDueDates(ctx, args.tenantId, bills);
      return { assigned: 0 };
    }
    let n = await startingBackfillNumber(ctx, args.tenantId, bills, missing.length);
    await backfillDueDates(ctx, args.tenantId, bills);
    for (const b of missing) {
      n += 1;
      await ctx.db.patch(b._id, { number: n });
    }
    await bumpCounterTo(ctx, args.tenantId, n);
    return { assigned: missing.length };
  },
});
