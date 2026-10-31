// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup(pendingOnSelectedBill = false) {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Settlement tenant",
      createdAt: 1,
    });
    const adminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Settlement client",
      address: "Address",
      code: "CL-SETTLEMENT",
      status: "active",
      balanceDue: 3_000,
      createdAt: 1,
    });
    const januaryBill = await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2025,
      month: 1,
      currency: "USD",
      lines: [],
      total: 1_000,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    const marchBill = await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2025,
      month: 3,
      currency: "USD",
      lines: [],
      total: 2_000,
      status: "partial",
      createdAt: 2,
      updatedAt: 2,
    });
    const aprilBill = await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2025,
      month: 4,
      currency: "USD",
      lines: [],
      total: 500,
      status: "open",
      createdAt: 3,
      updatedAt: 3,
    });
    const approvedPaymentId = await ctx.db.insert("payments", {
      tenantId,
      billId: marchBill,
      clientId,
      amount: 500,
      currency: "USD",
      method: "cash",
      status: "approved",
      collectedBy: adminId,
      createdAt: 4,
    });
    const futurePendingPaymentId = await ctx.db.insert("payments", {
      tenantId,
      billId: aprilBill,
      clientId,
      amount: 100,
      currency: "USD",
      method: "cash",
      status: "pending",
      collectedBy: adminId,
      createdAt: 5,
    });
    const selectedPendingPaymentId = pendingOnSelectedBill
      ? await ctx.db.insert("payments", {
          tenantId,
          billId: marchBill,
          clientId,
          amount: 100,
          currency: "USD",
          method: "cash",
          status: "pending",
          collectedBy: adminId,
          createdAt: 6,
        })
      : null;
    return {
      tenantId,
      adminId,
      clientId,
      januaryBill,
      marchBill,
      aprilBill,
      approvedPaymentId,
      futurePendingPaymentId,
      selectedPendingPaymentId,
    };
  });
  return { t, ...ids };
}

describe("office bill settlement through the registered Convex mutation", () => {
  it("settles prior and selected periods, preserves existing collections, and ignores future pending rows", async () => {
    const {
      t,
      adminId,
      tenantId,
      clientId,
      januaryBill,
      marchBill,
      aprilBill,
      approvedPaymentId,
      futurePendingPaymentId,
    } = await setup();
    const admin = t.withIdentity({ subject: adminId });

    const result = await admin.mutation(api.bills.settlePrevious, {
      billId: marchBill,
    });

    expect(result.settled.map((entry) => entry.billId)).toEqual([
      januaryBill,
      marchBill,
    ]);
    const state = await t.run(async (ctx) => ({
      january: await ctx.db.get(januaryBill),
      march: await ctx.db.get(marchBill),
      april: await ctx.db.get(aprilBill),
      client: await ctx.db.get(clientId),
      payments: await ctx.db.query("payments").withIndex("by_client", (q) =>
        q.eq("clientId", clientId),
      ).collect(),
      events: await ctx.db.query("events").withIndex("by_tenant_recent", (q) =>
        q.eq("tenantId", tenantId),
      ).collect(),
    }));

    expect(state.january?.status).toBe("paid");
    expect(state.march?.status).toBe("paid");
    expect(state.april?.status).toBe("open");
    expect(state.client?.balanceDue).toBe(500);
    expect(state.payments).toHaveLength(4);
    expect(state.payments.find((payment) => payment._id === approvedPaymentId))
      .toMatchObject({ amount: 500, status: "approved" });
    expect(state.payments.find((payment) => payment._id === futurePendingPaymentId))
      .toMatchObject({ amount: 100, status: "pending" });
    expect(state.payments.filter((payment) => payment.note === "Office settlement"))
      .toHaveLength(2);
    expect(state.payments.filter((payment) => payment.note === "Office settlement")
      .map((payment) => payment.amount).sort((a, b) => a - b)).toEqual([1_000, 1_500]);
    expect(state.events.filter((event) => event.type === "bill.settled"))
      .toHaveLength(2);

    await expect(admin.mutation(api.bills.settlePrevious, { billId: marchBill }))
      .rejects.toThrow(/Nothing to settle/);
    await t.run(async (ctx) => {
      expect(await ctx.db.query("payments").withIndex("by_client", (q) =>
        q.eq("clientId", clientId),
      ).collect()).toHaveLength(4);
    });
  });

  it("rejects pending collections on the settlement range before any writes", async () => {
    const {
      t,
      adminId,
      clientId,
      januaryBill,
      marchBill,
      approvedPaymentId,
      futurePendingPaymentId,
      selectedPendingPaymentId,
    } = await setup(true);
    if (!selectedPendingPaymentId) throw new Error("Expected pending fixture");
    const admin = t.withIdentity({ subject: adminId });

    await expect(admin.mutation(api.bills.settlePrevious, { billId: marchBill }))
      .rejects.toThrow(/Resolve pending collections/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(januaryBill)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(marchBill)).toMatchObject({ status: "partial" });
      const payments = await ctx.db.query("payments").withIndex("by_client", (q) =>
        q.eq("clientId", clientId),
      ).collect();
      expect(payments).toHaveLength(3);
      expect(await ctx.db.get(approvedPaymentId)).toMatchObject({ status: "approved" });
      expect(await ctx.db.get(futurePendingPaymentId)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(selectedPendingPaymentId)).toMatchObject({ status: "pending" });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });
});
