import { v } from "convex/values";
import {
  query,
  mutation,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireTenantAdmin, requireTenantId, canManageSettings } from "./roles";

export const billNumberCounterKey = (tenantId: Id<"tenants">) =>
  `${tenantId}:bill_number`;

/**
 * Atomically reserve the next sequential bill number for a tenant.
 *
 * Convex mutations are serialized per table-document, so read-modify-patch on
 * the single counter document is race-free: concurrent billing runs each get a
 * distinct, strictly-increasing number. A missing counter is created on first
 * use starting from 1. Gap-free numbering is a best effort: numbers allocated
 * inside a mutation that later throws are not rolled back — for government
 * sequences this is the industry-standard "documented gap" model; the audit
 * event log explains any gap.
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

  if (!counter) {
    await ctx.db.insert("counters", { key, value: 1 });
    return 1;
  }
  const next = counter.value + 1;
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

    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();
    const unnumbered = bills.filter((b) => b.number === undefined).length;
    const maxNumber = bills.reduce((m, b) => Math.max(m, b.number ?? 0), 0);
    const counter = await ctx.db
      .query("counters")
      .withIndex("by_key", (q) =>
        q.eq("key", billNumberCounterKey(tenantId)),
      )
      .unique();
    return {
      totalBills: bills.length,
      numbered: bills.length - unnumbered,
      unnumbered,
      maxNumber,
      nextNumber: Math.max(maxNumber, counter?.value ?? 0) + 1,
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
    const user = await requireTenantAdmin(ctx);
    const { tenantId } = await requireTenantId(ctx);
    if (!tenantId) throw new Error("No tenant assigned to this account");

    const bills = await ctx.db
      .query("bills")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .collect();

    // Backfill due dates while we're here (older bills predate the field).
    await backfillDueDates(ctx, tenantId, bills);

    // Keep existing numbers; only fill the holes in chronological order.
    const missing = bills
      .filter((b) => b.number === undefined)
      .sort(
        (a, b) =>
          a.year - b.year ||
          a.month - b.month ||
          a.createdAt - b.createdAt,
      );
    if (missing.length === 0) return { assigned: 0 };

    const maxExisting = bills.reduce((m, b) => Math.max(m, b.number ?? 0), 0);
    let n = maxExisting;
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
      .collect();
    await backfillDueDates(ctx, args.tenantId, bills);
    const missing = bills
      .filter((b) => b.number === undefined)
      .sort(
        (a, b) =>
          a.year - b.year || a.month - b.month || a.createdAt - b.createdAt,
      );
    if (missing.length === 0) return { assigned: 0 };
    const maxExisting = bills.reduce((m, b) => Math.max(m, b.number ?? 0), 0);
    let n = maxExisting;
    for (const b of missing) {
      n += 1;
      await ctx.db.patch(b._id, { number: n });
    }
    await bumpCounterTo(ctx, args.tenantId, n);
    return { assigned: missing.length };
  },
});
