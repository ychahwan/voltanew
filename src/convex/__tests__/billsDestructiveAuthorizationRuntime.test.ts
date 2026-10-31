// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup(withPendingPayment = false) {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);

  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Bill tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Bill tenant B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const officeA = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const collectorA = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA, name: "Client A", address: "A", code: "CL-DA",
      status: "active", balanceDue: 100, createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB, name: "Client B", address: "B", code: "CL-DB",
      status: "active", balanceDue: 200, createdAt: 2,
    });
    const billA = await ctx.db.insert("bills", {
      tenantId: tenantA, clientId: clientA, year: 2026, month: 10,
      currency: "USD", lines: [], total: 100, status: "open", createdAt: 1, updatedAt: 1,
    });
    const billB = await ctx.db.insert("bills", {
      tenantId: tenantB, clientId: clientB, year: 2026, month: 10,
      currency: "USD", lines: [], total: 200, status: "open", createdAt: 2, updatedAt: 2,
    });
    const paymentId = withPendingPayment
      ? await ctx.db.insert("payments", {
          tenantId: tenantA, billId: billA, clientId: clientA, amount: 25,
          currency: "USD", method: "cash", status: "pending", collectedBy: collectorA,
          createdAt: 3,
        })
      : null;
    return { tenantA, tenantB, adminA, officeA, collectorA, adminB, clientA, clientB, billA, billB, paymentId };
  });
  return { t, ...ids };
}

describe("bill void and delete authorization through registered Convex mutations", () => {
  it("rejects anonymous, office, and collector requests without changing financial records", async () => {
    const { t, officeA, collectorA, billA, clientA } = await setup();
    const office = t.withIdentity({ subject: officeA });
    const collector = t.withIdentity({ subject: collectorA });

    await expect(t.mutation(api.bills.voidBill, { id: billA })).rejects.toThrow(/Not authenticated/);
    await expect(t.mutation(api.bills.deleteBill, { id: billA })).rejects.toThrow(/Not authenticated/);
    await expect(office.mutation(api.bills.voidBill, { id: billA })).rejects.toThrow(/Forbidden/);
    await expect(office.mutation(api.bills.deleteBill, { id: billA })).rejects.toThrow(/Forbidden/);
    await expect(collector.mutation(api.bills.voidBill, { id: billA })).rejects.toThrow(/Forbidden/);
    await expect(collector.mutation(api.bills.deleteBill, { id: billA })).rejects.toThrow(/Forbidden/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("denies a tenant administrator access to another tenant's bill", async () => {
    const { t, adminA, billB, clientB } = await setup();
    const tenantAdmin = t.withIdentity({ subject: adminA });

    await expect(tenantAdmin.mutation(api.bills.voidBill, { id: billB })).rejects.toThrow(/wrong tenant/);
    await expect(tenantAdmin.mutation(api.bills.deleteBill, { id: billB })).rejects.toThrow(/wrong tenant/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(billB)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(clientB)).toMatchObject({ balanceDue: 200 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });

  it("preserves a bill and pending collection when void or delete is attempted", async () => {
    const { t, adminA, billA, clientA, paymentId } = await setup(true);
    if (!paymentId) throw new Error("Expected pending collection fixture");
    const tenantAdmin = t.withIdentity({ subject: adminA });

    await expect(tenantAdmin.mutation(api.bills.voidBill, { id: billA }))
      .rejects.toThrow(/recorded collections/);
    await expect(tenantAdmin.mutation(api.bills.deleteBill, { id: billA }))
      .rejects.toThrow(/payments recorded/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(billA)).toMatchObject({ status: "open" });
      expect(await ctx.db.get(paymentId)).toMatchObject({ status: "pending", amount: 25 });
      expect(await ctx.db.get(clientA)).toMatchObject({ balanceDue: 100 });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });
});
