// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

it("keeps period analytics unavailable after a partial backfill fails and resumes after repair", async () => {
  const currentPeriod = new Date();
  const currentYear = currentPeriod.getFullYear();
  const currentMonth = currentPeriod.getMonth() + 1;
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const { adminId, invalidBillId, validClientId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Migration recovery tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Migration foreign tenant", createdAt: 2 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const validClientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Valid client",
      address: "Test",
      code: "CL-MIGRATION-RECOVERY",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId,
      name: "Foreign client",
      address: "Other",
      code: "CL-MIGRATION-FOREIGN",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    for (let index = 0; index < 250; index += 1) {
      await ctx.db.insert("bills", {
        tenantId,
        clientId: validClientId,
        year: currentYear,
        month: currentMonth,
        currency: "USD",
        lines: [],
        total: 10,
        status: "open",
        createdAt: index + 1,
        updatedAt: index + 1,
      });
    }
    const invalidBillId = await ctx.db.insert("bills", {
      tenantId,
      clientId: foreignClientId,
      year: currentYear,
      month: currentMonth,
      currency: "USD",
      lines: [],
      total: 10,
      status: "open",
      createdAt: 251,
      updatedAt: 251,
    });
    return { adminId, invalidBillId, validClientId };
  });

  const asAdmin = t.withIdentity({ subject: adminId });
  await expect(asAdmin.query(api.bills.analytics, {})).resolves.toEqual({
    available: false,
    reason: "history_limit",
  });

  const backfillBills = makeFunctionReference<"mutation">("overviewRollups:backfillPeriodBills");
  const drainMigrations = async () => {
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
  };

  await t.mutation(backfillBills, {});
  await drainMigrations();

  // The first batch has contributed data, but an inconsistent bill/client
  // relationship in a later batch must prevent partial totals from leaking.
  await expect(asAdmin.query(api.bills.analytics, {})).resolves.toEqual({
    available: false,
    reason: "history_limit",
  });

  await t.run(async (ctx) => {
    await ctx.db.patch(invalidBillId, { clientId: validClientId });
  });
  await t.mutation(backfillBills, {});
  await drainMigrations();

  const backfillPayments = makeFunctionReference<"mutation">("overviewRollups:backfillPeriodPayments");
  const validatePayments = makeFunctionReference<"mutation">("overviewRollups:validatePeriodPaymentTotals");
  await t.mutation(backfillPayments, {});
  await drainMigrations();
  await t.mutation(validatePayments, {});
  await drainMigrations();

  await expect(asAdmin.query(api.bills.analytics, {})).resolves.toMatchObject({
    available: true,
    outcome: { open: 251, partial: 0, paid: 0, total: 251 },
    trend: expect.arrayContaining([
      expect.objectContaining({ billed: 2_510, collected: 0, billCount: 251 }),
    ]),
  });
}, 60_000);
