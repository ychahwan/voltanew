// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api, internal } from "../_generated/api";
import { modules } from "../test.setup";

describe("resumable bill generation runtime", () => {
  it("reuses one active generation job when two requests start concurrently", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Concurrent jobs", createdAt: 1 });
      return await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    });
    const admin = t.withIdentity({ subject: adminId });

    const [first, second] = await Promise.all([
      admin.mutation(api.bills.startGenerationJob, { year: 2026, month: 10 }),
      admin.mutation(api.bills.startGenerationJob, { year: 2026, month: 10 }),
    ]);
    const jobs = await t.run(async (ctx) => ctx.db.query("billGenerationJobs").collect());

    expect(first.jobId).toBe(second.jobId);
    expect([first.existing, second.existing].filter((existing) => !existing)).toHaveLength(1);
    expect(jobs).toHaveLength(1);
  });

  it("does not double-generate a bill when concurrent requests target the same client period", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Concurrent generation", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("settings", {
        tenantId,
        currency: "USD",
        defaultCablePrice: 500,
        usdToLbpRate: 89_700,
        stationStatus: "operational",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Concurrent client",
        address: "Address",
        code: "CL-CONCURRENT",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "TV",
        code: "CAB-CONCURRENT",
        location: "Site",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        clientId,
        cabinetId,
        code: "TV-CONCURRENT",
        status: "active",
      });
      return { adminId, clientId };
    });
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.all([
      admin.mutation(api.bills.generateForPeriod, {
        year: 2026,
        month: 9,
        clientIds: [clientId],
      }),
      admin.mutation(api.bills.generateForPeriod, {
        year: 2026,
        month: 9,
        clientIds: [clientId],
      }),
    ]);

    const state = await t.run(async (ctx) => ({
      bills: await ctx.db.query("bills").collect(),
      client: await ctx.db.get(clientId),
    }));
    expect(results.reduce((created, result) => created + result.created, 0)).toBe(1);
    expect(state.bills).toHaveLength(1);
    expect(state.client?.balanceDue).toBe(44_850_000);
  });

  it("refreshes a stale client balance from the validated rollup before adding a generated bill", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    migrations.register(t);
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Balance refresh generation", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("settings", {
        tenantId, currency: "USD", defaultCablePrice: 500, usdToLbpRate: 89_700, stationStatus: "operational",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Stale balance client", address: "Address", code: "CL-BALANCE-REFRESH",
        status: "active", balanceDue: 99_999, createdAt: 1,
      });
      const paidBillId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 8, currency: "USD", lines: [], total: 100,
        status: "partial", createdAt: 1, updatedAt: 1,
      });
      await ctx.db.insert("payments", {
        tenantId, clientId, billId: paidBillId, amount: 40, currency: "USD", method: "cash",
        status: "approved", collectedBy: adminId, createdAt: 2,
      });
      await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 7, currency: "LBP", lines: [], total: 300,
        status: "open", createdAt: 3, updatedAt: 3,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "TV", code: "CAB-BALANCE-REFRESH",
        location: "Site", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, clientId, cabinetId, code: "TVC-BALANCE-REFRESH", status: "active",
      });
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
    for (const migration of [
      "overviewRollups:backfillPeriodBills",
      "overviewRollups:backfillPeriodPayments",
      "overviewRollups:validatePeriodPaymentTotals",
      "overviewRollups:backfillClientBalanceBills",
      "overviewRollups:backfillClientBalancePayments",
      "overviewRollups:validateClientBalanceTotals",
    ]) {
      await runAndDrain(migration);
    }

    const result = await t.withIdentity({ subject: adminId }).mutation(api.bills.generateForPeriod, {
      year: 2026, month: 9, clientIds: [clientId],
    });
    expect(result).toMatchObject({ created: 1, skipped: 0 });
    const generated = await t.run((ctx) => ctx.db.query("bills")
      .withIndex("by_client_period", (q) => q.eq("clientId", clientId))
      .collect());
    expect(generated.find((bill) => bill.year === 2026 && bill.month === 9)).toMatchObject({
      currency: "LBP",
      total: 44_850_000,
      usdToLbpRate: 89_700,
    });
  }, 90_000);

  it("allocates distinct bill numbers when different clients generate concurrently", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    const { adminId, clients } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Concurrent numbering", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("settings", {
        tenantId, currency: "USD", defaultCablePrice: 500, usdToLbpRate: 89_700, stationStatus: "operational",
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "TV", code: "CAB-NUMBER-RACE",
        location: "Site", status: "operational",
      });
      const clients = await Promise.all(["A", "B"].map(async (suffix) => {
        const clientId = await ctx.db.insert("clients", {
          tenantId, name: `Client ${suffix}`, address: "Address", code: `CL-NUMBER-${suffix}`,
          status: "active", balanceDue: 0, createdAt: 1,
        });
        await ctx.db.insert("tvCables", {
          tenantId, clientId, cabinetId, code: `TV-NUMBER-${suffix}`, status: "active",
        });
        return clientId;
      }));
      return { adminId, clients };
    });
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.allSettled(clients.map((clientId) =>
      admin.mutation(api.bills.generateForPeriod, {
        year: 2026, month: 10, clientIds: [clientId],
      }),
    ));

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(results.flatMap((result) => result.status === "fulfilled" ? [result.value.created] : []))
      .toEqual([1, 1]);
    const bills = await t.run(async (ctx) => ctx.db.query("bills").collect());
    const numbers = bills.map((bill) => bill.number).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(bills).toHaveLength(2);
    expect(numbers).toEqual([1, 2]);
    expect(new Set(numbers).size).toBe(2);
    // The active tenant has exactly one counter whose value equals the maximum issued number.
    const counterState = await t.run(async (ctx) => {
      const tenant = await ctx.db.query("tenants").first();
      return tenant ? await ctx.db.query("counters")
        .withIndex("by_key", (q) => q.eq("key", `${tenant._id}:bill_number`))
        .collect() : [];
    });
    expect(counterState).toHaveLength(1);
    expect(counterState[0]?.value).toBe(2);
  });

  it("keeps legacy backfill and concurrent generation on one unique tenant sequence", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Backfill allocation race", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("settings", {
        tenantId, currency: "USD", defaultCablePrice: 500, usdToLbpRate: 89_700, stationStatus: "operational",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "New bill client", address: "Address", code: "CL-BACKFILL-RACE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "TV", code: "CAB-BACKFILL-RACE",
        location: "Site", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, clientId, cabinetId, code: "TV-BACKFILL-RACE", status: "active",
      });
      await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 8, currency: "USD", lines: [],
        total: 100, status: "open", createdAt: 2, updatedAt: 2,
      });
      return { adminId, clientId };
    });
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.allSettled([
      admin.mutation(api.billNumbers.assignMissingNumbers, {}),
      admin.mutation(api.bills.generateForPeriod, {
        year: 2026, month: 10, clientIds: [clientId],
      }),
    ]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const tenantState = await t.run(async (ctx) => {
      const tenant = await ctx.db.get((await ctx.db.query("tenants").first())!._id);
      if (!tenant) throw new Error("Tenant disappeared");
      const bills = await ctx.db.query("bills")
        .withIndex("by_tenant", (q) => q.eq("tenantId", tenant._id))
        .collect();
      const counters = await ctx.db.query("counters")
        .withIndex("by_key", (q) => q.eq("key", `${tenant._id}:bill_number`))
        .collect();
      return { bills, counters };
    });
    const numbers = tenantState.bills
      .map((bill) => bill.number)
      .filter((number): number is number => number !== undefined);
    expect(tenantState.bills).toHaveLength(2);
    expect(numbers.every((number) => Number.isSafeInteger(number) && number > 0)).toBe(true);
    expect(new Set(numbers).size).toBe(2);
    expect(tenantState.counters).toHaveLength(1);
    expect(tenantState.counters[0]?.value).toBe(Math.max(...numbers));
  });

  it("limits the cable-detail bill preview to the six rows it renders", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Preview tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Preview client",
        address: "Address",
        code: "CL-PREVIEW",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      for (let year = 2020; year < 2030; year += 1) {
        await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year,
          month: 1,
          currency: "USD",
          lines: [],
          total: 100,
          status: "open",
          createdAt: year,
          updatedAt: year,
        });
      }
      return { adminId, clientId };
    });

    const rows = await t.withIdentity({ subject: adminId }).query(api.bills.listForClient, { clientId });
    expect(rows).toHaveLength(6);
    expect(rows.map((bill) => bill.year)).toEqual([2029, 2028, 2027, 2026, 2025, 2024]);
  });

  it("processes tenant clients in bounded cursor pages and resumes from persisted progress", async () => {
    vi.useFakeTimers();
    try {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Generation tenant", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Other tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("settings", {
        tenantId,
        currency: "USD",
        defaultCablePrice: 500,
        usdToLbpRate: 89_700,
        stationStatus: "operational",
      });
      for (let index = 0; index < 23; index += 1) {
        const clientId = await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          phone: index === 0 ? "+15550001111" : undefined,
          address: "Address",
          code: `CL-${index}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
        await ctx.db.insert("tvCables", {
          tenantId,
          clientId,
          cabinetId: await ctx.db.insert("cabinets", {
            tenantId,
            kind: "tv",
            name: `Cabinet ${index}`,
            code: `CAB-${index}`,
            location: "Site",
            status: "operational",
          }),
          code: `TV-${index}`,
          status: "active",
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: otherTenantId,
        name: "Foreign client",
        address: "Other address",
        code: "FOREIGN",
        status: "active",
        balanceDue: 0,
        createdAt: 24,
      });
      await ctx.db.insert("tvCables", {
        tenantId: otherTenantId,
        clientId: foreignClientId,
        cabinetId: await ctx.db.insert("cabinets", {
          tenantId: otherTenantId,
          kind: "tv",
          name: "Foreign cabinet",
          code: "FOREIGN-CAB",
          location: "Elsewhere",
          status: "operational",
        }),
        code: "FOREIGN-TV",
        status: "active",
      });
      return { adminId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    const started = await asAdmin.mutation(api.bills.startGenerationJob, { year: 2026, month: 9 });
    const duplicate = await asAdmin.mutation(api.bills.startGenerationJob, { year: 2026, month: 9 });
    expect(duplicate).toEqual({ jobId: started.jobId, existing: true });

    let progress = await asAdmin.query(api.bills.generationJobForPeriod, { year: 2026, month: 9 });
    expect(progress?.status).toBe("queued");
    expect(progress?.processedClients).toBe(0);

    await t.finishAllScheduledFunctions(() => vi.runAllTimers(), 10);
    progress = await asAdmin.query(api.bills.generationJobForPeriod, { year: 2026, month: 9 });
    expect(progress).toMatchObject({
      status: "completed",
      processedClients: 23,
      createdBills: 23,
      skippedBills: 0,
    });

    const billCount = await t.run(async (ctx) => (await ctx.db.query("bills").collect()).length);
    expect(billCount).toBe(23);
    const firstBillPage = await asAdmin.query(api.bills.list, {
      year: 2026,
      month: 9,
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(firstBillPage.page.find((bill) => bill.clientInfo?.phone === "+15550001111")?.clientInfo).toMatchObject({
      name: "Client 0",
      code: "CL-0",
    });

    // A second explicit generation attempt is idempotent for the period.
    const second = await asAdmin.mutation(api.bills.startGenerationJob, { year: 2026, month: 9 });
    expect(second.existing).toBe(false);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers(), 10);
    const secondProgress = await asAdmin.query(api.bills.generationJobForPeriod, { year: 2026, month: 9 });
    expect(secondProgress).toMatchObject({
      status: "completed",
      processedClients: 23,
      createdBills: 0,
      skippedBills: 23,
    });
    const afterRetry = await t.run(async (ctx) => (await ctx.db.query("bills").collect()).length);
    expect(afterRetry).toBe(23);
    } finally {
      vi.useRealTimers();
    }
  });

  it("commits the next scheduled page atomically with cursor progress", async () => {
    vi.useFakeTimers();
    try {
      const t = convexTest(schema, modules);
      const jobId = await t.run(async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", { name: "Atomic continuation", createdAt: 1 });
        const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
        await ctx.db.insert("settings", {
          tenantId,
          currency: "USD",
          defaultCablePrice: 500,
          usdToLbpRate: 89_700,
          stationStatus: "operational",
        });
        for (let index = 0; index < 11; index += 1) {
          await ctx.db.insert("clients", {
            tenantId,
            name: `Suspended ${index}`,
            address: "Address",
            code: `CL-S-${index}`,
            status: "suspended",
            balanceDue: 0,
            createdAt: index,
          });
        }
        return await ctx.db.insert("billGenerationJobs", {
          tenantId,
          startedBy: adminId,
          year: 2026,
          month: 9,
          status: "queued",
          cursor: null,
          processedClients: 0,
          createdBills: 0,
          skippedBills: 0,
          createdAt: 1,
          updatedAt: 1,
        });
      });

      // Run just the transaction the worker action invokes, then model that
      // action disappearing before it can enqueue anything itself.
      await t.mutation(internal.bills.processGenerationJobPage, { jobId });
      const afterFirstPage = await t.run((ctx) => ctx.db.get(jobId));
      expect(afterFirstPage).toMatchObject({ status: "processing", processedClients: 10 });

      await t.finishAllScheduledFunctions(() => vi.runAllTimers(), 10);
      const afterContinuation = await t.run((ctx) => ctx.db.get(jobId));
      expect(afterContinuation).toMatchObject({
        status: "completed",
        processedClients: 11,
        createdBills: 0,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("denies job creation to office operators and does not expose another tenant's job", async () => {
    const t = convexTest(schema, modules);
    const { adminId, officeId, foreignAdminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const officeId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      const foreignAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenantId });
      return { adminId, officeId, foreignAdminId };
    });
    const started = await t.withIdentity({ subject: adminId }).mutation(api.bills.startGenerationJob, {
      year: 2026,
      month: 9,
    });
    await expect(t.withIdentity({ subject: officeId }).mutation(api.bills.startGenerationJob, {
      year: 2026,
      month: 9,
    })).rejects.toThrow(/Forbidden/);
    await t.mutation(internal.bills.failGenerationJob, { jobId: started.jobId });
    const failed = await t.withIdentity({ subject: adminId }).query(api.bills.generationJobForPeriod, {
      year: 2026,
      month: 9,
    });
    expect(failed?.status).toBe("failed");
    await expect(t.withIdentity({ subject: foreignAdminId }).query(api.bills.generationJobForPeriod, {
      year: 2026,
      month: 9,
    })).resolves.toBeNull();
  });
});
