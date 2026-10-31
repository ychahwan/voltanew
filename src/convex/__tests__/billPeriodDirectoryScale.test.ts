// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

it("lists exact bill periods beyond the legacy history cap and tracks bill changes", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const now = Date.now();
  const { adminId, targetBillId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Period directory tenant", createdAt: now });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const highHistoryClientId = await ctx.db.insert("clients", {
      tenantId, name: "Long history", address: "Test", code: "CL-PERIOD-HISTORY",
      status: "active", balanceDue: 0, createdAt: now,
    });
    const targetClientId = await ctx.db.insert("clients", {
      tenantId, name: "Target bill", address: "Test", code: "CL-PERIOD-TARGET",
      status: "active", balanceDue: 0, createdAt: now,
    });
    // Keep the Convex test fixture lightweight; large-tenant correctness is
    // supplied by the Aggregate range/count path rather than fixture size.
    for (let index = 0; index < 500; index += 1) {
      await ctx.db.insert("bills", {
        tenantId, clientId: highHistoryClientId, year: 2026, month: 9,
        currency: "USD", lines: [], total: 100, status: "open",
        createdAt: now + index, updatedAt: now + index,
      });
    }
    const targetBillId = await ctx.db.insert("bills", {
      tenantId, clientId: targetClientId, year: 2026, month: 9,
      currency: "USD", lines: [], total: 100, status: "open",
      createdAt: now + 501, updatedAt: now + 501,
    });
    await ctx.db.insert("bills", {
      tenantId, clientId: targetClientId, year: 2026, month: 10,
      currency: "USD", lines: [], total: 100, status: "void",
      createdAt: now + 502, updatedAt: now + 502,
    });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign period tenant", createdAt: now + 1 });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId, name: "Foreign", address: "Other", code: "CL-PERIOD-FOREIGN",
      status: "active", balanceDue: 0, createdAt: now + 1,
    });
    await ctx.db.insert("bills", {
      tenantId: foreignTenantId, clientId: foreignClientId, year: 2027, month: 1,
      currency: "USD", lines: [], total: 100, status: "open",
      createdAt: now + 503, updatedAt: now + 503,
    });
    return { adminId, targetBillId };
  });

  const asAdmin = t.withIdentity({ subject: adminId });
  await expect(asAdmin.query(api.bills.listPeriods, {})).resolves.toEqual({
    available: true,
    periods: [
      { year: 2026, month: 10, count: 1 },
      { year: 2026, month: 9, count: 501 },
    ],
  });

  const backfillDirectory = makeFunctionReference<"mutation">(
    "overviewRollups:backfillBillPeriodDirectory",
  );
  await t.mutation(backfillDirectory, {});
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
  }

  await expect(asAdmin.query(api.bills.listPeriods, {})).resolves.toEqual({
    available: true,
    periods: [
      { year: 2026, month: 10, count: 1 },
      { year: 2026, month: 9, count: 501 },
    ],
  });

  await asAdmin.mutation(api.bills.voidBill, { id: targetBillId });
  await expect(asAdmin.query(api.bills.listPeriods, {})).resolves.toMatchObject({
    periods: [{ year: 2026, month: 10, count: 1 }, { year: 2026, month: 9, count: 501 }],
  });
  await asAdmin.mutation(api.bills.deleteBill, { id: targetBillId });
  await expect(asAdmin.query(api.bills.listPeriods, {})).resolves.toMatchObject({
    periods: [{ year: 2026, month: 10, count: 1 }, { year: 2026, month: 9, count: 500 }],
  });
}, 600_000);
