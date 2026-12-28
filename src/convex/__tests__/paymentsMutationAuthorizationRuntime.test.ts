// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const tenantB = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 2,
    });
    const adminA = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantA,
    });
    const officeA = await ctx.db.insert("users", {
      role: "office_operator",
      tenantId: tenantA,
    });
    const collectorA = await ctx.db.insert("users", {
      role: "collector",
      tenantId: tenantA,
    });
    const adminB = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantB,
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA,
      name: "Client A",
      address: "Address A",
      code: "CL-A",
      status: "active",
      balanceDue: 100,
      createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB,
      name: "Client B",
      address: "Address B",
      code: "CL-B",
      status: "active",
      balanceDue: 100,
      createdAt: 2,
    });
    const billA = await ctx.db.insert("bills", {
      tenantId: tenantA,
      clientId: clientA,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    const billB = await ctx.db.insert("bills", {
      tenantId: tenantB,
      clientId: clientB,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      status: "open",
      createdAt: 2,
      updatedAt: 2,
    });
    const paymentA = await ctx.db.insert("payments", {
      tenantId: tenantA,
      billId: billA,
      clientId: clientA,
      amount: 50,
      currency: "USD",
      method: "cash",
      status: "pending",
      collectedBy: collectorA,
      createdAt: 3,
    });
    const paymentB = await ctx.db.insert("payments", {
      tenantId: tenantB,
      billId: billB,
      clientId: clientB,
      amount: 50,
      currency: "USD",
      method: "cash",
      status: "pending",
      collectedBy: adminB,
      createdAt: 4,
    });
    return {
      tenantA,
      adminA,
      adminB,
      officeA,
      collectorA,
      clientA,
      clientB,
      billA,
      billB,
      paymentA,
      paymentB,
    };
  });
  return { t, ...ids };
}

describe("payment recording and approval authorization through public Convex endpoints", () => {
  it("records, reviews, refreshes balances, and prints statements within tenant scope", async () => {
    const { t, adminA, adminB, collectorA, billA, billB, clientA, clientB } = await setup();
    const collector = t.withIdentity({ subject: collectorA });
    const admin = t.withIdentity({ subject: adminA });
    const foreignAdmin = t.withIdentity({ subject: adminB });

    const paymentId = await collector.mutation(api.payments.record, {
      billId: billA,
      amount: 25,
      method: "cash",
    });
    const pendingRows = await admin.query(api.payments.listWithBillPage, {
      status: "pending",
      paginationOpts: { cursor: null, numItems: 50 },
    });
    expect(pendingRows.page.some((payment) => payment._id === paymentId)).toBe(true);
    await expect(collector.mutation(api.payments.approve, { id: paymentId }))
      .rejects.toThrow(/Forbidden/);
    await expect(foreignAdmin.mutation(api.payments.approve, { id: paymentId }))
      .rejects.toThrow(/wrong tenant/);
    await expect(foreignAdmin.query(api.bills.listForPrint, { ids: [billA] }))
      .resolves.toEqual([]);
    await expect(admin.query(api.clients.balance, { clientId: clientA }))
      .resolves.toMatchObject({ status: "available", amount: 100, byCurrency: [{ currency: "USD", amount: 100 }] });

    await admin.mutation(api.payments.approve, { id: paymentId });

    await expect(admin.query(api.clients.balance, { clientId: clientA }))
      .resolves.toMatchObject({ status: "available", amount: 75, byCurrency: [{ currency: "USD", amount: 75 }] });
    await expect(foreignAdmin.query(api.clients.balance, { clientId: clientA }))
      .resolves.toBeNull();
    await expect(foreignAdmin.query(api.clients.balance, { clientId: clientB }))
      .resolves.toMatchObject({ status: "available", amount: 100 });
    await expect(admin.query(api.bills.listForPrint, { ids: [billA] }))
      .resolves.toMatchObject([{ status: "partial", total: 100, paidAmount: 25, dueAmount: 75, paymentHistory: [{ amount: 25, currency: "USD", source: "collection" }] }]);
    await expect(admin.query(api.bills.listForPrint, { ids: [billB] }))
      .resolves.toEqual([]);
    await t.run(async (ctx) => {
      expect(await ctx.db.get(billA)).toMatchObject({ status: "partial" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 75 });
      expect(await ctx.db.get(billB)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientB)).toMatchObject({ balanceDue: 100 });
    });
  });

  it("rejects anonymous access to both financial mutations", async () => {
    const { t, billA, paymentA } = await setup();

    await expect(t.mutation(api.payments.record, {
      billId: billA,
      amount: 25,
      method: "cash",
    })).rejects.toThrow(/Not authenticated/);
    await expect(t.mutation(api.payments.approve, { id: paymentA }))
      .rejects.toThrow(/Not authenticated/);
  });

  it("denies office collection recording and collector/office approval without writes", async () => {
    const { t, officeA, collectorA, billA, paymentA, clientA } = await setup();
    const office = t.withIdentity({ subject: officeA });
    const collector = t.withIdentity({ subject: collectorA });

    await expect(office.mutation(api.payments.record, {
      billId: billA,
      amount: 25,
      method: "cash",
    })).rejects.toThrow(/Forbidden/);
    await expect(collector.mutation(api.payments.approve, { id: paymentA }))
      .rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.payments.approve, { id: paymentA }))
      .rejects.toThrow(/Forbidden/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(paymentA)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("denies unauthorized bulk approval endpoints before changing payments, bills, clients, or audit history", async () => {
    const { t, officeA, collectorA, paymentA, billA, clientA } = await setup();

    await expect(t.mutation(api.payments.approveMany, { ids: [paymentA] }))
      .rejects.toThrow(/Not authenticated/);
    await expect(t.mutation(api.payments.approveAll, {}))
      .rejects.toThrow(/Not authenticated/);

    for (const userId of [officeA, collectorA]) {
      const user = t.withIdentity({ subject: userId });
      await expect(user.mutation(api.payments.approveMany, { ids: [paymentA] }))
        .rejects.toThrow(/Forbidden/);
      await expect(user.mutation(api.payments.approveAll, {}))
        .rejects.toThrow(/Forbidden/);
    }

    await t.run(async (ctx) => {
      expect(await ctx.db.get(paymentA)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("rejects cross-tenant bill recording and approval without changing either tenant", async () => {
    const {
      t,
      adminA,
      billB,
      paymentB,
      clientB,
      billA,
      clientA,
    } = await setup();
    const admin = t.withIdentity({ subject: adminA });

    await expect(admin.mutation(api.payments.record, {
      billId: billB,
      amount: 25,
      method: "cash",
    })).rejects.toThrow(/wrong tenant/);
    await expect(admin.mutation(api.payments.approve, { id: paymentB }))
      .rejects.toThrow(/wrong tenant/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(paymentB)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(billB)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientB)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("rejects a mixed-tenant bulk approval before approving any local collection", async () => {
    const { t, adminA, paymentA, paymentB, billA, clientA } = await setup();
    const admin = t.withIdentity({ subject: adminA });

    await expect(admin.mutation(api.payments.approveMany, {
      ids: [paymentA, paymentB],
    })).rejects.toThrow(/unavailable or no longer pending/i);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(paymentA)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(paymentB)).toMatchObject({ status: "pending" });
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });
});
