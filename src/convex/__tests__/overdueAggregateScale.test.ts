// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { modules } from "../test.setup";

it("backfills overdue totals beyond the legacy cap and tracks live ledger changes", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const now = Date.now();
  const { adminId, billIds } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Overdue scale tenant",
      createdAt: now,
    });
    const adminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Overdue scale client",
      address: "Test",
      code: "CL-OVERDUE-SCALE",
      status: "active",
      balanceDue: 0,
      createdAt: now,
    });
    const billIds: Id<"bills">[] = [];
    for (let index = 0; index < 501; index += 1) {
      billIds.push(
        await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year: 2026,
          month: 9,
          currency: "USD",
          lines: [],
          total: 100,
          status: "open",
          dueDate: index === 500 ? 0 : now - 10 * 86_400_000,
          createdAt: now + index,
          updatedAt: now + index,
        }),
      );
    }
    return { adminId, billIds };
  });

  const asAdmin = t.withIdentity({ subject: adminId });
  await expect(
    asAdmin.query(api.bills.overdueAgeingSummary, {}),
  ).resolves.toEqual({
    available: false,
    count: 0,
    currencies: [],
    reason: "rollup_required",
  });

  const backfillPeriodBills = makeFunctionReference<"mutation">(
    "overviewRollups:backfillPeriodBills",
  );
  const backfillPeriodPayments = makeFunctionReference<"mutation">(
    "overviewRollups:backfillPeriodPayments",
  );
  const validatePayments = makeFunctionReference<"mutation">(
    "overviewRollups:validatePeriodPaymentTotals",
  );
  const backfillOverdue = makeFunctionReference<"mutation">(
    "overviewRollups:backfillOverdueBills",
  );
  await t.mutation(backfillPeriodBills, {});
  await t.mutation(backfillPeriodPayments, {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
  await t.mutation(validatePayments, {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
  await t.mutation(backfillOverdue, {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }

  await expect(
    asAdmin.query(api.bills.overdueAgeingSummary, {}),
  ).resolves.toMatchObject({
    available: true,
    count: 501,
    currencies: [
      {
        currency: "USD",
        count: 501,
        amount: 50_100,
        buckets: [
          { bucket: "d30", count: 500, amount: 50_000 },
          { bucket: "d60p", count: 1, amount: 100 },
        ],
      },
    ],
  });

  const paymentId = await asAdmin.mutation(api.payments.record, {
    billId: billIds[0]!,
    amount: 25,
    method: "cash",
  });
  await asAdmin.mutation(api.payments.approve, { id: paymentId });
  await expect(
    asAdmin.query(api.bills.overdueAgeingSummary, {}),
  ).resolves.toMatchObject({
    count: 501,
    currencies: [{ currency: "USD", count: 501, amount: 50_075 }],
  });

  await asAdmin.mutation(api.bills.voidBill, { id: billIds[1]! });
  await asAdmin.mutation(api.bills.deleteBill, { id: billIds[2]! });
  await expect(
    asAdmin.query(api.bills.overdueAgeingSummary, {}),
  ).resolves.toMatchObject({
    count: 499,
    currencies: [
      {
        currency: "USD",
        count: 499,
        amount: 49_875,
        buckets: [
          { bucket: "d30", count: 498, amount: 49_775 },
          { bucket: "d60p", count: 1, amount: 100 },
        ],
      },
    ],
  });
}, 180_000);
