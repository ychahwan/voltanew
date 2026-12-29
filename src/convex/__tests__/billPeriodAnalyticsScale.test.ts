// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { modules } from "../test.setup";

describe("high-volume bill-period analytics", () => {
  it("backfills exact invoice-period totals past the legacy analytics cap and tracks approvals", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const previous = new Date(year, month - 2, 1);
    const { adminId, payableBillId, voidableBillId, deletableBillId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Scale tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Scale client", address: "Test", code: "CL-PERIOD-SCALE",
        status: "active", balanceDue: 100_600, createdAt: 1,
      });
      let payableBillId: Id<"bills"> | undefined;
      let voidableBillId: Id<"bills"> | undefined;
      let deletableBillId: Id<"bills"> | undefined;
      // Analytics' bounded legacy path rejects a period over 250 bills. Keep
      // this integration fixture just above that threshold; the separate
      // client-balance and payment tests exercise their 8,001-row safeguards.
      for (let index = 0; index < 251; index += 1) {
        const billId = await ctx.db.insert("bills", {
          tenantId, clientId, year, month, currency: "USD", lines: [], total: 100,
          status: "open", createdAt: index + 1, updatedAt: index + 1,
        });
        if (index === 0) payableBillId = billId;
        if (index === 1) voidableBillId = billId;
        if (index === 2) deletableBillId = billId;
      }
      await ctx.db.insert("bills", {
        tenantId, clientId, year, month, currency: "USD", lines: [], total: 100,
        status: "void", createdAt: 300, updatedAt: 300,
      });
      const previousBillId = await ctx.db.insert("bills", {
        tenantId, clientId, year: previous.getFullYear(), month: previous.getMonth() + 1,
        currency: "USD", lines: [], total: 500, status: "partial", createdAt: 301, updatedAt: 301,
      });
      await ctx.db.insert("payments", {
        tenantId, billId: previousBillId, clientId, amount: 40, currency: "USD",
        method: "transfer", status: "approved", collectedBy: adminId, createdAt: Date.now(),
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign", address: "Other", code: "CL-FOREIGN",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year, month, currency: "USD",
        lines: [], total: 900_000, status: "open", createdAt: 1, updatedAt: 1,
      });
      if (!payableBillId || !voidableBillId || !deletableBillId) throw new Error("Missing test bills");
      return { adminId, payableBillId, voidableBillId, deletableBillId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.bills.analytics, {})).resolves.toEqual({
      available: false,
      reason: "history_limit",
    });

    const backfillBills = makeFunctionReference<"mutation">("overviewRollups:backfillPeriodBills");
    const backfillPayments = makeFunctionReference<"mutation">("overviewRollups:backfillPeriodPayments");
    const backfillCollections = makeFunctionReference<"mutation">("overviewRollups:backfillPayments");
    const validatePayments = makeFunctionReference<"mutation">("overviewRollups:validatePeriodPaymentTotals");
    await t.mutation(backfillBills, {});
    await t.mutation(backfillPayments, {});
    await t.mutation(backfillCollections, {});
    await t.mutation(validatePayments, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
    await t.mutation(backfillBills, {});
    await t.mutation(backfillPayments, {});
    await t.mutation(backfillCollections, {});
    await t.mutation(validatePayments, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }

    const beforeLiveWrite = await asAdmin.query(api.bills.analytics, {});
    expect(beforeLiveWrite).toMatchObject({
      available: true,
      currency: "USD",
      methodTotals: { cash: 0, transfer: 0 },
      outcome: { open: 251, partial: 0, paid: 0, total: 251 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 25_100, collected: 0, billCount: 251 }),
        expect.objectContaining({ billed: 500, collected: 40, outstanding: 460, billCount: 1 }),
      ]),
    });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 1,
      totals: [{ currency: "USD", pending: 0, approved: 40, total: 40 }],
    });
    await expect(asAdmin.query(api.bills.totalsByPeriod, { year, month })).resolves.toEqual({
      available: true,
      totals: [{ currency: "USD", total: 25_100, open: 25_100, paid: 0, count: 251 }],
    });

    const paymentId = await asAdmin.mutation(api.payments.record, {
      billId: payableBillId,
      amount: 25,
      method: "cash",
    });
    await asAdmin.mutation(api.payments.approve, { id: paymentId });

    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 2,
      totals: [{ currency: "USD", pending: 0, approved: 65, total: 65 }],
    });

    await expect(asAdmin.query(api.bills.analytics, {})).resolves.toMatchObject({
      available: true,
      methodTotals: { cash: 25, transfer: 0 },
      outcome: { open: 250, partial: 1, paid: 0, total: 251 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 25_100, collected: 25, outstanding: 25_075, billCount: 251 }),
      ]),
    });
    await expect(asAdmin.query(api.bills.totalsByPeriod, { year, month })).resolves.toEqual({
      available: true,
      totals: [{ currency: "USD", total: 25_100, open: 25_000, paid: 0, count: 251 }],
    });

    await asAdmin.mutation(api.bills.voidBill, { id: voidableBillId });
    await expect(asAdmin.query(api.bills.analytics, {})).resolves.toMatchObject({
      available: true,
      outcome: { open: 249, partial: 1, paid: 0, total: 250 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 25_000, collected: 25, outstanding: 24_975, billCount: 250 }),
      ]),
    });
    await expect(asAdmin.query(api.bills.totalsByPeriod, { year, month })).resolves.toEqual({
      available: true,
      totals: [{ currency: "USD", total: 25_000, open: 24_900, paid: 0, count: 250 }],
    });

    await asAdmin.mutation(api.bills.deleteBill, { id: deletableBillId });
    await expect(asAdmin.query(api.bills.analytics, {})).resolves.toMatchObject({
      available: true,
      outcome: { open: 248, partial: 1, paid: 0, total: 249 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 24_900, collected: 25, outstanding: 24_875, billCount: 249 }),
      ]),
    });
    await expect(asAdmin.query(api.bills.totalsByPeriod, { year, month })).resolves.toEqual({
      available: true,
      totals: [{ currency: "USD", total: 24_900, open: 24_800, paid: 0, count: 249 }],
    });
  }, 60_000);
});
