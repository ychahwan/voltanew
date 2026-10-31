// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

it("keeps client balances on canonical fallback until a failed partial rollup is repaired and validated", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const { adminId, clientId, foreignClientId, lastBillId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Balance rollup tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign balance tenant", createdAt: 2 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Balance client", address: "Test", code: "CL-BALANCE-ROLLUP",
      status: "active", balanceDue: 999_999, createdAt: 1,
    });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId, name: "Foreign balance client", address: "Other",
      code: "CL-BALANCE-ROLLUP-FOREIGN", status: "active", balanceDue: 0, createdAt: 2,
    });
    let lastBillId: Id<"bills"> | undefined;
    for (let index = 0; index < 101; index += 1) {
      lastBillId = await ctx.db.insert("bills", {
        tenantId,
        clientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 1_000,
        status: "open",
        createdAt: index + 1,
        updatedAt: index + 1,
      });
    }
    if (!lastBillId) throw new Error("Expected seeded balance bill");
    return { adminId, clientId, foreignClientId, lastBillId };
  });

  const asAdmin = t.withIdentity({ subject: adminId });
  const migration = (name: string) => makeFunctionReference<"mutation">(name);
  const runAndDrain = async (name: string) => {
    await t.mutation(migration(name), {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
  };

  // Satisfy the independent prerequisites for client-balance rollups.
  await runAndDrain("overviewRollups:backfillPeriodBills");
  await runAndDrain("overviewRollups:backfillPeriodPayments");
  await runAndDrain("overviewRollups:validatePeriodPaymentTotals");

  // Simulate a legacy relationship becoming inconsistent after those completed
  // migrations. The balance backfill contributes its first batch, then fails.
  await t.run(async (ctx) => {
    await ctx.db.patch(lastBillId, { clientId: foreignClientId });
  });
  await runAndDrain("overviewRollups:backfillClientBalanceBills");
  await runAndDrain("overviewRollups:backfillClientBalancePayments");

  // A failed/incomplete balance rollup must not expose its partial aggregate.
  // The legacy path sees the current canonical source and ignores the stale cache.
  await expect(asAdmin.query(api.clients.balance, { clientId })).resolves.toEqual({
    status: "available",
    amount: 100_000,
    byCurrency: [{ currency: "USD", amount: 100_000 }],
  });

  await t.run(async (ctx) => {
    await ctx.db.patch(lastBillId, { clientId });
  });
  await runAndDrain("overviewRollups:backfillClientBalanceBills");
  await runAndDrain("overviewRollups:validateClientBalanceTotals");

  await expect(asAdmin.query(api.clients.balance, { clientId })).resolves.toEqual({
    status: "available",
    amount: 101_000,
    byCurrency: [{ currency: "USD", amount: 101_000 }],
  });
}, 90_000);

it("withholds balances when approved-payment rollup fails partway and resumes after repair", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const { adminId, clientId, lastPaymentId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Payment balance tenant", createdAt: 1 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Paid client", address: "Test", code: "CL-PAYMENT-BALANCE",
      status: "active", balanceDue: 999_999, createdAt: 1,
    });
    const billIds: Id<"bills">[] = [];
    for (let index = 0; index < 101; index += 1) {
      billIds.push(await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 1_000, status: "open", createdAt: index + 1, updatedAt: index + 1,
      }));
    }
    let lastPaymentId: Id<"payments"> | undefined;
    for (let index = 0; index < billIds.length; index += 1) {
      lastPaymentId = await ctx.db.insert("payments", {
        tenantId, clientId, billId: billIds[index]!, currency: "USD", amount: 100,
        method: "cash", status: "approved", collectedBy: adminId, createdAt: index + 1,
      });
    }
    if (!lastPaymentId) throw new Error("Expected seeded approved payment");
    return { adminId, clientId, lastPaymentId };
  });

  const asAdmin = t.withIdentity({ subject: adminId });
  const migration = (name: string) => makeFunctionReference<"mutation">(name);
  const runAndDrain = async (name: string) => {
    await t.mutation(migration(name), {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
  };

  await runAndDrain("overviewRollups:backfillPeriodBills");
  await runAndDrain("overviewRollups:backfillPeriodPayments");
  await runAndDrain("overviewRollups:validatePeriodPaymentTotals");
  await runAndDrain("overviewRollups:backfillClientBalanceBills");

  // A malformed approved amount after the first payment batch must leave the
  // client-balance aggregate unavailable and source-history reads fail closed.
  await t.run(async (ctx) => {
    await ctx.db.patch(lastPaymentId, { amount: 0 });
  });
  await runAndDrain("overviewRollups:backfillClientBalancePayments");
  await expect(asAdmin.query(api.clients.balance, { clientId })).resolves.toEqual({
    status: "unavailable",
  });

  await t.run(async (ctx) => {
    await ctx.db.patch(lastPaymentId, { amount: 100 });
  });
  await runAndDrain("overviewRollups:backfillClientBalancePayments");
  await runAndDrain("overviewRollups:validateClientBalanceTotals");
  await expect(asAdmin.query(api.clients.balance, { clientId })).resolves.toEqual({
    status: "available",
    amount: 90_900,
    byCurrency: [{ currency: "USD", amount: 90_900 }],
  });
}, 90_000);

it("reconciles a client history above the fallback cap after rollups are validated", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const { adminId, clientId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Large reconciliation tenant", createdAt: 1 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Large history client", address: "Test", code: "CL-LARGE-RECONCILIATION",
      status: "active", balanceDue: 0, createdAt: 1,
    });
    for (let index = 0; index < 8_001; index += 1) {
      await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 100, status: "open", createdAt: index + 1, updatedAt: index + 1,
      });
    }
    return { adminId, clientId };
  });

  const runAndDrain = async (name: string) => {
    await t.mutation(makeFunctionReference<"mutation">(name), {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
  };
  await runAndDrain("overviewRollups:backfillPeriodBills");
  await runAndDrain("overviewRollups:backfillPeriodPayments");
  await runAndDrain("overviewRollups:validatePeriodPaymentTotals");
  await runAndDrain("overviewRollups:backfillClientBalanceBills");
  await runAndDrain("overviewRollups:backfillClientBalancePayments");
  await runAndDrain("overviewRollups:validateClientBalanceTotals");

  const admin = t.withIdentity({ subject: adminId });
  const preview = await admin.query(api.clientBalance.previewReconciliation, {});
  expect(preview.rows).toEqual([expect.objectContaining({
    clientId,
    storedBalanceDue: 0,
    authoritativeBalanceDue: 800_100,
    difference: 800_100,
  })]);

  await expect(admin.mutation(api.clientBalance.applyReconciliation, {
    confirm: "RECONCILE_REVIEWED_BALANCES",
    items: [{
      clientId,
      expectedStoredBalanceDue: 0,
      expectedAuthoritativeBalanceDue: 800_100,
    }],
  })).resolves.toEqual({ updated: 1, unchanged: 0 });
  await t.run(async (ctx) => {
    expect((await ctx.db.get(clientId))?.balanceDue).toBe(800_100);
  });
}, 1_200_000);
