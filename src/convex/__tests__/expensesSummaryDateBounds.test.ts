// @vitest-environment edge-runtime
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

async function summaryFor(dates: string[]) {
  const t = convexTest(schema, modules);
  migrations.register(t);
  const adminId = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Expense date tenant", createdAt: Date.now() });
    const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const categoryId = await ctx.db.insert("expenseCategories", {
      tenantId,
      name: "Fuel",
      icon: "Fuel",
      color: "amber",
      isTemplate: false,
      status: "active",
    });
    for (const date of dates) {
      await ctx.db.insert("expenses", {
        tenantId,
        categoryId,
        amount: 100,
        currency: "USD",
        date,
        status: "paid",
        recordedBy: userId,
        createdAt: Date.now(),
      });
    }
    return userId;
  });
  return await t.withIdentity({ subject: adminId }).query(api.expenses.summary, {});
}

it("excludes future calendar dates from rolling expense summaries", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-23T12:00:00.000Z"));
  try {
    await expect(summaryFor(["2026-10-23", "2026-10-24"])).resolves.toEqual({
      available: true,
      day: 100,
      dayLbp: 0,
      week: 100,
      weekLbp: 0,
      month: 100,
      monthLbp: 0,
      currency: "USD",
    });
  } finally {
    vi.useRealTimers();
  }
});

it("fails closed when an in-range historical expense has a malformed date", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-23T12:00:00.000Z"));
  try {
    await expect(summaryFor(["2026-10-99"])).resolves.toEqual({
      available: false,
      day: 0,
      week: 0,
      month: 0,
      dayLbp: 0,
      weekLbp: 0,
      monthLbp: 0,
      currency: "USD",
    });
  } finally {
    vi.useRealTimers();
  }
});
