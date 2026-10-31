// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { PURGE_TABLES } from "../platform";
import { sumTenantPaymentsByCurrencyAndStatus } from "../financialAggregates";
import { modules } from "../test.setup";

describe("payment total aggregate at tenant scale", () => {
  it("rejects internal collection creation and approval for archived clients", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "paymentTotals");
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Archived collection", createdAt: 1 });
      const collectorId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Archived client", address: "Address", code: "CL-ARCHIVED-INTERNAL",
        status: "archived", balanceDue: 100, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      return { tenantId, collectorId, clientId, billId };
    });

    await expect(t.mutation(internal.payments.recordInternal, {
      tenantId: ids.tenantId,
      billId: ids.billId,
      clientId: ids.clientId,
      amount: 25, currency: "USD", method: "cash",
      collectedBy: ids.collectorId,
    })).rejects.toThrow(/archived clients/i);
    const paymentId = await t.run((ctx) => ctx.db.insert("payments", {
      tenantId: ids.tenantId,
      billId: ids.billId,
      clientId: ids.clientId,
      amount: 25,
      currency: "USD",
      method: "cash",
      status: "pending",
      collectedBy: ids.collectorId,
      createdAt: 2,
    }));
    await expect(t.mutation(internal.payments.approveInternal, { paymentId }))
      .rejects.toThrow(/archived clients/i);
    await expect(t.run(async (ctx) => ({
      payments: await ctx.db.query("payments").collect(),
      bill: await ctx.db.get(ids.billId),
      client: await ctx.db.get(ids.clientId),
      events: await ctx.db.query("events").collect(),
    }))).resolves.toMatchObject({
      payments: [expect.objectContaining({ status: "pending" })],
      bill: expect.objectContaining({ status: "open" }),
      client: expect.objectContaining({ balanceDue: 100 }),
      events: [],
    });
  });

  it("serializes concurrent duplicate submissions from the same collector", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Duplicate collections", createdAt: 1 });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-CONCURRENT-DUPLICATE",
        status: "active", balanceDue: 1_000, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 1_000,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      return { collectorId, clientId, billId };
    });
    const collector = t.withIdentity({ subject: ids.collectorId });

    const results = await Promise.allSettled([
      collector.mutation(api.payments.record, { billId: ids.billId, amount: 250, method: "cash" }),
      collector.mutation(api.payments.record, { billId: ids.billId, amount: 250, method: "cash" }),
    ]);

    const state = await t.run(async (ctx) => ({
      payments: await ctx.db.query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", ids.billId))
        .collect(),
      bill: await ctx.db.get(ids.billId),
      client: await ctx.db.get(ids.clientId),
    }));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(state.payments).toHaveLength(1);
    expect(state.payments[0]?.status).toBe("pending");
    expect(state.payments[0]?.amount).toBe(250);
    expect(state.bill?.status).toBe("open");
    expect(state.client?.balanceDue).toBe(1_000);
  });

  it("serializes concurrent collection submissions so reservations cannot exceed the bill", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Concurrent collections", createdAt: 1 });
      const firstCollectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const secondCollectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-CONCURRENT-RECORD",
        status: "active", balanceDue: 100, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      return { firstCollectorId, secondCollectorId, clientId, billId };
    });
    const firstCollector = t.withIdentity({ subject: ids.firstCollectorId });
    const secondCollector = t.withIdentity({ subject: ids.secondCollectorId });

    const results = await Promise.allSettled([
      firstCollector.mutation(api.payments.record, {
        billId: ids.billId, amount: 75, method: "cash",
      }),
      secondCollector.mutation(api.payments.record, {
        billId: ids.billId, amount: 75, method: "cash",
      }),
    ]);

    const state = await t.run(async (ctx) => ({
      payments: await ctx.db.query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", ids.billId))
        .collect(),
      bill: await ctx.db.get(ids.billId),
      client: await ctx.db.get(ids.clientId),
    }));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(state.payments).toHaveLength(1);
    expect(state.payments[0]?.status).toBe("pending");
    expect(state.payments[0]?.amount).toBe(75);
    expect(state.bill?.status).toBe("open");
    expect(state.client?.balanceDue).toBe(100);
  });

  it("serializes concurrent approvals so two pending rows cannot over-collect one bill", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Concurrent approvals", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-CONCURRENT-PAY",
        status: "active", balanceDue: 100, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      const paymentIds = await Promise.all([1, 2].map((index) => ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 75, currency: "USD", method: "cash",
        status: "pending", collectedBy: adminId, createdAt: index,
      })));
      return { adminId, clientId, billId, paymentIds };
    });
    const admin = t.withIdentity({ subject: ids.adminId });

    const results = await Promise.allSettled(ids.paymentIds.map((id) =>
      admin.mutation(api.payments.approve, { id }),
    ));

    const state = await t.run(async (ctx) => ({
      payments: await ctx.db.query("payments").withIndex("by_bill", (q) => q.eq("billId", ids.billId)).collect(),
      bill: await ctx.db.get(ids.billId),
      client: await ctx.db.get(ids.clientId),
    }));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect(state.payments.filter((payment) => payment.status === "approved").reduce((sum, payment) => sum + payment.amount, 0)).toBe(75);
    expect(state.bill?.status).toBe("partial");
    expect(state.client?.balanceDue).toBe(25);
  });

  it("bulk approval settles fitting collections oldest-first without over-collecting", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Bulk collection approval", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-BULK-OLDEST",
        status: "active", balanceDue: 100, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      const [oldestId, newestId] = await Promise.all([1, 2].map((createdAt) =>
        ctx.db.insert("payments", {
          tenantId, billId, clientId, amount: 75, currency: "USD", method: "cash",
          status: "pending", collectedBy: adminId, createdAt,
        }),
      ));
      return { tenantId, adminId, clientId, billId, oldestId, newestId };
    });
    const admin = t.withIdentity({ subject: ids.adminId });

    await expect(admin.mutation(api.payments.approveMany, {
      ids: [ids.newestId, ids.oldestId],
    })).resolves.toEqual({ approved: 1, rejected: 1, total: 75 });

    const state = await t.run(async (ctx) => ({
      oldest: await ctx.db.get(ids.oldestId),
      newest: await ctx.db.get(ids.newestId),
      bill: await ctx.db.get(ids.billId),
      client: await ctx.db.get(ids.clientId),
      events: await Promise.all([ids.oldestId, ids.newestId].map((paymentId) =>
        ctx.db.query("events")
          .withIndex("by_tenant_entity_entityId", (q) =>
            q.eq("tenantId", ids.tenantId)
              .eq("entity", "payments")
              .eq("entityId", paymentId),
          )
          .first(),
      )),
    }));
    expect(state.oldest?.status).toBe("approved");
    expect(state.newest).toMatchObject({ status: "rejected", reviewedBy: ids.adminId });
    expect(state.bill?.status).toBe("partial");
    expect(state.client?.balanceDue).toBe(25);
    expect(state.events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "payment.approved",
        entityId: ids.oldestId,
        actorId: ids.adminId,
      }),
      expect.objectContaining({
        type: "payment.rejected",
        entityId: ids.newestId,
        actorId: ids.adminId,
      }),
    ]));
  });

  it("rejects a mixed-tenant approval request before changing local payments", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Local approval tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign approval tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const localClientId = await ctx.db.insert("clients", {
        tenantId, name: "Local client", address: "Local", code: "CL-LOCAL-APPROVAL",
        status: "active", balanceDue: 100, createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign client", address: "Foreign", code: "CL-FOREIGN-APPROVAL",
        status: "active", balanceDue: 100, createdAt: 2,
      });
      const localBillId = await ctx.db.insert("bills", {
        tenantId, clientId: localClientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      const foreignBillId = await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 2, updatedAt: 2,
      });
      const localPaymentId = await ctx.db.insert("payments", {
        tenantId, billId: localBillId, clientId: localClientId, amount: 100, currency: "USD", method: "cash",
        status: "pending", collectedBy: adminId, createdAt: 1,
      });
      const foreignCollectorId = await ctx.db.insert("users", {
        role: "collector",
        tenantId: foreignTenantId,
      });
      const foreignPaymentId = await ctx.db.insert("payments", {
        tenantId: foreignTenantId, billId: foreignBillId, clientId: foreignClientId, amount: 100,
        currency: "USD", method: "cash", status: "pending", collectedBy: foreignCollectorId, createdAt: 2,
      });
      return { adminId, foreignTenantId, localPaymentId, foreignPaymentId, foreignBillId, foreignClientId };
    });

    await expect(t.withIdentity({ subject: ids.adminId }).mutation(api.payments.approveMany, {
      ids: [ids.foreignPaymentId, ids.localPaymentId],
    })).rejects.toThrow(/unavailable or no longer pending/i);

    await expect(t.run(async (ctx) => ({
      localPayment: await ctx.db.get(ids.localPaymentId),
      foreignPayment: await ctx.db.get(ids.foreignPaymentId),
      foreignBill: await ctx.db.get(ids.foreignBillId),
      foreignClient: await ctx.db.get(ids.foreignClientId),
      foreignEvents: await ctx.db.query("events")
        .withIndex("by_tenant_entity_entityId", (q) =>
          q.eq("tenantId", ids.foreignTenantId)
            .eq("entity", "payments")
            .eq("entityId", ids.foreignPaymentId),
        )
        .collect(),
    }))).resolves.toMatchObject({
      localPayment: { status: "pending" },
      foreignPayment: { status: "pending" },
      foreignBill: { status: "open" },
      foreignClient: { balanceDue: 100 },
      foreignEvents: [],
    });
  });

  it("fails closed above the pre-rollup limit then returns exact backfilled totals", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Large history", address: "Test", code: "CL-SCALE", status: "active",
        balanceDue: 1_000_010, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 1_000_000,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      return { tenantId, adminId, clientId, billId };
    });

    // The legacy path is capped at 8,000 rows per status. Keep this test
    // focused on that guard: backfill behavior is covered below at realistic
    // functional scale, without multiplying 8,001 aggregate writes in CI.
    for (let batchStart = 0; batchStart < 8_001; batchStart += 1_000) {
      await t.run(async (ctx) => {
        const end = Math.min(batchStart + 1_000, 8_001);
        for (let index = batchStart; index < end; index += 1) {
          await ctx.db.insert("payments", {
            tenantId: ids.tenantId,
            billId: ids.billId,
            clientId: ids.clientId,
            amount: 1,
            currency: "USD",
            method: "cash",
            status: "pending",
            collectedBy: ids.adminId,
            createdAt: index,
          });
        }
      });
    }

    const asAdmin = t.withIdentity({ subject: ids.adminId });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: false,
      totalRecordCount: null,
      totals: [],
    });

    const backfillPayments = makeFunctionReference<"mutation">(
      "overviewRollups:backfillPayments",
    );
    await t.mutation(backfillPayments, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }

    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 8_001,
      totals: [
        { currency: "USD", pending: 8_001, approved: 0, total: 8_001 },
      ],
    });

    const rejectedPaymentId = await t.run(async (ctx) => {
      const payment = await ctx.db
        .query("payments")
        .withIndex("by_bill", (q) => q.eq("billId", ids.billId))
        .first();
      return payment?._id ?? null;
    });
    expect(rejectedPaymentId).not.toBeNull();
    if (!rejectedPaymentId) throw new Error("Expected a seeded pending payment");

    await asAdmin.mutation(api.payments.reject, { id: rejectedPaymentId });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 8_001,
      totals: [
        { currency: "USD", pending: 8_000, approved: 0, total: 8_000 },
      ],
    });

    await asAdmin.mutation(api.payments.removeMany, { ids: [rejectedPaymentId] });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 8_000,
      totals: [
        { currency: "USD", pending: 8_000, approved: 0, total: 8_000 },
      ],
    });
  }, 600_000);

  it("backfills tenant-isolated totals and tracks payment creation and approval", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Test", code: "CL-SCALE", status: "active",
        balanceDue: 60, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 60,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      const lbpBillId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 11, currency: "LBP", lines: [], total: 10,
        status: "open", createdAt: 2, updatedAt: 2,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign", address: "Other", code: "CL-OTHER",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignBillId = await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 10,
        currency: "USD", lines: [], total: 1_000, status: "open", createdAt: 1, updatedAt: 1,
      });
      for (let index = 0; index < 2; index += 1) {
        await ctx.db.insert("payments", {
          tenantId, billId, clientId, amount: 1, currency: "USD", method: "cash",
          status: "pending", collectedBy: adminId, createdAt: index + 1,
        });
      }
      await ctx.db.insert("payments", {
        tenantId, billId: lbpBillId, clientId, amount: 2, currency: "LBP", method: "cash",
        status: "approved", collectedBy: adminId, createdAt: 3,
      });
      await ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 500, currency: "USD", method: "cash",
        status: "rejected", collectedBy: adminId, createdAt: 4,
      });
      await ctx.db.insert("payments", {
        tenantId: foreignTenantId, billId: foreignBillId, clientId: foreignClientId,
        amount: 700, currency: "USD", method: "cash", status: "pending",
        collectedBy: adminId, createdAt: 5,
      });
      return { tenantId, adminId, clientId, billId, foreignClientId };
    });

    const asAdmin = t.withIdentity({ subject: ids.adminId });
    const expected = {
      available: true,
      totalRecordCount: 4,
      totals: [
        { currency: "USD", pending: 2, approved: 0, total: 2 },
        { currency: "LBP", pending: 0, approved: 2, total: 2 },
      ],
    };
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual(expected);
    const internalRecordArgs = {
      tenantId: ids.tenantId,
      billId: ids.billId,
      clientId: ids.clientId,
      amount: 1,
      currency: "USD" as const,
      method: "cash" as const,
      collectedBy: ids.adminId,
    };
    await expect(t.mutation(internal.payments.recordInternal, {
      ...internalRecordArgs,
      clientId: ids.foreignClientId,
    })).rejects.toThrow(/relationship is inconsistent/);
    await expect(t.mutation(internal.payments.recordInternal, {
      ...internalRecordArgs,
      amount: 0,
    })).rejects.toThrow(/positive integer of cents/);
    await expect(t.mutation(internal.payments.recordInternal, {
      ...internalRecordArgs,
      amount: 59,
    })).rejects.toThrow(/remaining due/);
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual(expected);

    const backfillPayments = makeFunctionReference<"mutation">("overviewRollups:backfillPayments");
    await t.mutation(backfillPayments, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual(expected);

    const internalPaymentId = await t.mutation(internal.payments.recordInternal, {
      ...internalRecordArgs,
      amount: 10,
    });
    await expect(t.run(async (ctx) => ctx.db.query("events").collect())).resolves.toContainEqual(
      expect.objectContaining({
        type: "payment.created",
        entityId: internalPaymentId,
        actorId: ids.adminId,
      }),
    );
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 5,
      totals: [
        { currency: "USD", pending: 12, approved: 0, total: 12 },
        { currency: "LBP", pending: 0, approved: 2, total: 2 },
      ],
    });
    await t.mutation(internal.payments.approveInternal, { paymentId: internalPaymentId });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 5,
      totals: [
        { currency: "USD", pending: 2, approved: 10, total: 12 },
        { currency: "LBP", pending: 0, approved: 2, total: 2 },
      ],
    });

    const freshBillId = await t.run(async (ctx) => {
      const freshClientId = await ctx.db.insert("clients", {
        tenantId: ids.tenantId, name: "Fresh client", address: "Test", code: "CL-FRESH",
        status: "active", balanceDue: 50, createdAt: 10,
      });
      return await ctx.db.insert("bills", {
        tenantId: ids.tenantId, clientId: freshClientId, year: 2026, month: 11,
        currency: "USD", lines: [], total: 50, status: "open", createdAt: 10, updatedAt: 10,
      });
    });
    const paymentId = await asAdmin.mutation(api.payments.record, {
      billId: freshBillId, amount: 50, method: "cash",
    });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 6,
      totals: [
        { currency: "USD", pending: 52, approved: 10, total: 62 },
        { currency: "LBP", pending: 0, approved: 2, total: 2 },
      ],
    });
    await asAdmin.mutation(api.payments.approve, { id: paymentId });
    await expect(asAdmin.query(api.payments.totalsByCurrency, {})).resolves.toEqual({
      available: true,
      totalRecordCount: 6,
      totals: [
        { currency: "USD", pending: 2, approved: 60, total: 62 },
        { currency: "LBP", pending: 0, approved: 2, total: 2 },
      ],
    });
  }, 30_000);

  it("removes payment aggregate contributions during tenant deletion and platform purge", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "tvCableCounts");
    aggregate.register(t, "switchCounts");
    aggregate.register(t, "readingPeriodCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);

    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Purge aggregate", createdAt: 1 });
      const deletionTenantId = await ctx.db.insert("tenants", { name: "Tenant deletion aggregate", createdAt: 2 });
      const actorId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const deletionActorId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId: deletionTenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Client",
        address: "Address",
        code: "CL-PURGE-ROLLUP",
        status: "active",
        balanceDue: 1_000,
        createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId,
        clientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 1_000,
        status: "open",
        createdAt: 1,
        updatedAt: 1,
      });
      await ctx.db.insert("payments", {
        tenantId,
        billId,
        clientId,
        amount: 250,
        currency: "USD",
        method: "cash",
        status: "pending",
        collectedBy: actorId,
        createdAt: 1,
      });
      const deletionClientId = await ctx.db.insert("clients", {
        tenantId: deletionTenantId,
        name: "Deletion client",
        address: "Address",
        code: "CL-DELETE-ROLLUP",
        status: "active",
        balanceDue: 500,
        createdAt: 2,
      });
      const deletionBillId = await ctx.db.insert("bills", {
        tenantId: deletionTenantId,
        clientId: deletionClientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 500,
        status: "open",
        createdAt: 2,
        updatedAt: 2,
      });
      await ctx.db.insert("payments", {
        tenantId: deletionTenantId,
        billId: deletionBillId,
        clientId: deletionClientId,
        amount: 125,
        currency: "USD",
        method: "cash",
        status: "pending",
        collectedBy: deletionActorId,
        createdAt: 2,
      });
      return { tenantId, deletionTenantId };
    });

    const backfillPayments = makeFunctionReference<"mutation">(
      "overviewRollups:backfillPayments",
    );
    await t.mutation(backfillPayments, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }

    await expect(t.run((ctx) =>
      sumTenantPaymentsByCurrencyAndStatus(ctx, ids.tenantId),
    )).resolves.toEqual([250, 0, 0, 0]);

    await t.mutation(internal.tenantAdmin.deleteTenantChunkInternal, {
      tenantId: ids.deletionTenantId,
      limit: 1_000,
    });
    await expect(t.run((ctx) =>
      sumTenantPaymentsByCurrencyAndStatus(ctx, ids.deletionTenantId),
    )).resolves.toEqual([0, 0, 0, 0]);
    await expect(t.run((ctx) =>
      sumTenantPaymentsByCurrencyAndStatus(ctx, ids.tenantId),
    )).resolves.toEqual([250, 0, 0, 0]);

    const purged = await t.mutation(internal.platform.purgeChunkInternal, {
      limit: PURGE_TABLES.length,
    });
    expect(purged).toMatchObject({ payments: 1, bills: 1, clients: 1, tenants: 1 });
    await expect(t.run((ctx) =>
      sumTenantPaymentsByCurrencyAndStatus(ctx, ids.tenantId),
    )).resolves.toEqual([0, 0, 0, 0]);
  }, 30_000);
});
