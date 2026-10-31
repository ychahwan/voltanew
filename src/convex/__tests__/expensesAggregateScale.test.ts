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

it("backfills large expense history and keeps summary/category rollups exact", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const futureDate = new Date(now + 2 * 86_400_000).toISOString().slice(0, 10);
  const oldDate = new Date(now - 40 * 86_400_000).toISOString().slice(0, 10);
  const { adminId, powerCategoryId, firstExpenseId, secondExpenseId } =
    await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Expense scale tenant", createdAt: now });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const rentCategoryId = await ctx.db.insert("expenseCategories", {
        tenantId, name: "Rent", icon: "House", color: "blue", isTemplate: false, status: "active",
      });
      const powerCategoryId = await ctx.db.insert("expenseCategories", {
        tenantId, name: "Power", icon: "Zap", color: "amber", isTemplate: false, status: "active",
      });
      let firstExpenseId: Id<"expenses"> | undefined;
      let secondExpenseId: Id<"expenses"> | undefined;
      for (let index = 0; index < 1_500; index += 1) {
        const id = await ctx.db.insert("expenses", {
          tenantId,
          categoryId: rentCategoryId,
          amount: 100,
          currency: "USD",
          date: today,
          status: "pending",
          recordedBy: adminId,
          createdAt: now + index,
        });
        if (index === 0) firstExpenseId = id;
        if (index === 1) secondExpenseId = id;
      }
      await ctx.db.insert("expenses", {
        tenantId,
        categoryId: powerCategoryId,
        amount: 500,
        currency: "LBP",
        date: today,
        status: "paid",
        recordedBy: adminId,
        createdAt: now + 1_500,
      });
      // Future expenses remain in the category lifetime total, but must not
      // inflate the rolling day/week/month summary before or after backfill.
      await ctx.db.insert("expenses", {
        tenantId,
        categoryId: rentCategoryId,
        amount: 900,
        currency: "USD",
        date: futureDate,
        status: "pending",
        recordedBy: adminId,
        createdAt: now + 1_501,
      });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Other tenant", createdAt: now + 1 });
      const foreignCategoryId = await ctx.db.insert("expenseCategories", {
        tenantId: foreignTenantId, name: "Foreign", icon: "Tag", color: "slate",
        isTemplate: false, status: "active",
      });
      await ctx.db.insert("expenses", {
        tenantId: foreignTenantId,
        categoryId: foreignCategoryId,
        amount: 999_999,
        currency: "USD",
        date: today,
        status: "paid",
        recordedBy: adminId,
        createdAt: now + 1_501,
      });
      if (!firstExpenseId || !secondExpenseId) throw new Error("Missing expense fixture rows");
      return { adminId, powerCategoryId, firstExpenseId, secondExpenseId };
    });

  const asAdmin = t.withIdentity({ subject: adminId });
  await expect(asAdmin.query(api.expenses.summary, {})).resolves.toMatchObject({ available: false });
  await expect(asAdmin.query(api.bills.expensesByCategory, {})).resolves.toMatchObject({
    available: false,
    reason: "history_limit",
  });
  await expect(asAdmin.query(api.expenses.directoryCount, {})).resolves.toEqual({
    available: true,
    totalRecordCount: 1_502,
  });
  await expect(asAdmin.query(api.expenses.directoryCount, {
    year: Number(today.slice(0, 4)),
    month: Number(today.slice(5, 7)),
    currency: "LBP",
    status: "paid",
  })).resolves.toEqual({ available: true, totalRecordCount: 1 });

  const backfill = makeFunctionReference<"mutation">("overviewRollups:backfillExpenseAnalytics");
  const countBackfill = makeFunctionReference<"mutation">("overviewRollups:backfillExpenseDirectoryCounts");
  await t.mutation(backfill, {});
  await t.mutation(countBackfill, {});
  vi.useFakeTimers();
  try {
    // Bound scheduler draining: each migration may enqueue follow-up batches,
    // but this fixture's two 1,500-row backfills should finish well within 100
    // scheduled functions. This prevents recurring component work from making
    // the test runner advance fake time indefinitely.
    await t.finishAllScheduledFunctions(() => vi.runAllTimers(), 100);
  } finally {
    vi.useRealTimers();
  }

  await expect(asAdmin.query(api.expenses.summary, {})).resolves.toEqual({
    available: true,
    day: 150_000,
    dayLbp: 500,
    week: 150_000,
    weekLbp: 500,
    month: 150_000,
    monthLbp: 500,
    currency: "USD",
  });
  await expect(asAdmin.query(api.bills.expensesByCategory, {})).resolves.toEqual({
    available: true,
    categories: [{ name: "Rent", amount: 150_900 }],
  });
  await expect(asAdmin.query(api.expenses.directoryCount, {})).resolves.toEqual({
    available: true,
    totalRecordCount: 1_502,
  });

  await asAdmin.mutation(api.expenses.update, {
    id: firstExpenseId,
    amount: 200,
    currency: "LBP",
    date: oldDate,
    categoryId: powerCategoryId,
  });
  await asAdmin.mutation(api.expenses.remove, { id: secondExpenseId });
  await expect(asAdmin.query(api.expenses.directoryCount, {})).resolves.toEqual({
    available: true,
    totalRecordCount: 1_501,
  });
  await expect(asAdmin.query(api.expenses.summary, {})).resolves.toEqual({
    available: true,
    day: 149_800,
    dayLbp: 500,
    week: 149_800,
    weekLbp: 500,
    month: 149_800,
    monthLbp: 500,
    currency: "USD",
  });
  await expect(asAdmin.query(api.bills.expensesByCategory, {})).resolves.toEqual({
    available: true,
    categories: [{ name: "Rent", amount: 150_700 }],
  });

  const oldYear = Number(oldDate.slice(0, 4));
  const oldMonth = Number(oldDate.slice(5, 7));
  await expect(asAdmin.query(api.expenses.directoryCount, {
    year: oldYear,
    month: oldMonth,
    currency: "LBP",
    status: "pending",
  })).resolves.toEqual({ available: true, totalRecordCount: 1 });
  await expect(asAdmin.query(api.expenses.directoryCount, {
    year: oldYear,
    month: oldMonth,
    currency: "LBP",
    status: "paid",
  })).resolves.toEqual({ available: true, totalRecordCount: 0 });

  await asAdmin.mutation(api.expenses.update, { id: firstExpenseId, status: "paid" });
  await expect(asAdmin.query(api.expenses.directoryCount, {
    year: oldYear,
    month: oldMonth,
    currency: "LBP",
    status: "pending",
  })).resolves.toEqual({ available: true, totalRecordCount: 0 });
  await expect(asAdmin.query(api.expenses.directoryCount, {
    year: oldYear,
    month: oldMonth,
    currency: "LBP",
    status: "paid",
  })).resolves.toEqual({ available: true, totalRecordCount: 1 });
}, 600_000);
