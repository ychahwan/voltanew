// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

it("keeps overdue rollups current when either bill-number backfill adds legacy due dates", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const { tenantB, adminA, adminB } = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Number backfill A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Number backfill B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA, name: "A", address: "Test", code: "A-1", status: "active",
      balanceDue: 0, createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB, name: "B", address: "Test", code: "B-1", status: "active",
      balanceDue: 0, createdAt: 1,
    });
    await ctx.db.insert("bills", {
      tenantId: tenantA, clientId: clientA, year: 2025, month: 1, currency: "USD",
      lines: [], total: 125, status: "open", createdAt: 1, updatedAt: 1,
    });
    await ctx.db.insert("bills", {
      tenantId: tenantB, clientId: clientB, year: 2025, month: 1, currency: "USD",
      lines: [], total: 250, status: "open", createdAt: 1, updatedAt: 1,
    });
    return { tenantB, adminA, adminB };
  });

  const asAdminA = t.withIdentity({ subject: adminA });
  const asAdminB = t.withIdentity({ subject: adminB });
  const runMigration = (name: string) => makeFunctionReference<"mutation">(name);
  await t.mutation(runMigration("overviewRollups:backfillPeriodBills"), {});
  await t.mutation(runMigration("overviewRollups:backfillPeriodPayments"), {});
  await t.mutation(runMigration("overviewRollups:validatePeriodPaymentTotals"), {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
  await t.mutation(runMigration("overviewRollups:validatePeriodPaymentTotals"), {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }
  await t.mutation(runMigration("overviewRollups:backfillOverdueBills"), {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }

  await expect(asAdminA.query(api.bills.overdueAgeingSummary, {})).resolves.toMatchObject({
    available: true, count: 0,
  });
  await expect(asAdminB.query(api.bills.overdueAgeingSummary, {})).resolves.toMatchObject({
    available: true, count: 0,
  });

  await asAdminA.mutation(api.billNumbers.assignMissingNumbers, {});
  await t.mutation(runMigration("billNumbers:assignMissingNumbersInternal"), { tenantId: tenantB });

  await expect(asAdminA.query(api.bills.overdueAgeingSummary, {})).resolves.toMatchObject({
    available: true,
    count: 1,
    currencies: [{ currency: "USD", count: 1, amount: 125 }],
  });
  await expect(asAdminB.query(api.bills.overdueAgeingSummary, {})).resolves.toMatchObject({
    available: true,
    count: 1,
    currencies: [{ currency: "USD", count: 1, amount: 250 }],
  });
}, 90_000);
