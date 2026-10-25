// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "clientCounts");
  aggregate.register(t, "cabinetCounts");
  aggregate.register(t, "paymentTotals");
  migrations.register(t);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Concurrent bill actions", createdAt: 1 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Concurrent client", address: "Address", code: "CL-BILL-RACE",
      status: "active", balanceDue: 600, createdAt: 1,
    });
    const billId = await ctx.db.insert("bills", {
      tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 600,
      status: "open", createdAt: 1, updatedAt: 1,
    });
    return { tenantId, adminId, clientId, billId };
  });
  return { t, ...ids };
}

describe("bill financial mutation concurrency", () => {
  it("keeps concurrent paid overrides to one office-adjustment payment", async () => {
    const { t, adminId, billId, clientId } = await fixture();
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.allSettled([
      admin.mutation(api.bills.overrideStatus, { id: billId, status: "paid" }),
      admin.mutation(api.bills.overrideStatus, { id: billId, status: "paid" }),
    ]);
    const state = await t.run(async (ctx) => ({
      bill: await ctx.db.get(billId),
      client: await ctx.db.get(clientId),
      payments: await ctx.db.query("payments").withIndex("by_bill", (q) => q.eq("billId", billId)).collect(),
    }));

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(state.bill?.status).toBe("paid");
    expect(state.client?.balanceDue).toBe(0);
    expect(state.payments).toHaveLength(1);
    expect(state.payments[0]).toMatchObject({
      amount: 600, status: "approved", note: "Office adjustment", currency: "USD",
    });
  });

  it("makes a repeated concurrent bill void financially idempotent", async () => {
    const { t, tenantId, adminId, billId, clientId } = await fixture();
    const admin = t.withIdentity({ subject: adminId });

    const results = await Promise.allSettled([
      admin.mutation(api.bills.voidBill, { id: billId }),
      admin.mutation(api.bills.voidBill, { id: billId }),
    ]);
    const state = await t.run(async (ctx) => ({
      bill: await ctx.db.get(billId),
      client: await ctx.db.get(clientId),
      events: await ctx.db.query("events")
        .withIndex("by_tenant_entity_entityId", (q) =>
          q.eq("tenantId", tenantId)
            .eq("entity", "bills").eq("entityId", billId),
        )
        .collect(),
    }));

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(state.bill?.status).toBe("void");
    expect(state.client?.balanceDue).toBe(0);
    // The mutation's idempotent retry sees void and emits no duplicate event.
    expect(state.events.filter((event) => event.type === "bill.voided")).toHaveLength(1);
  });
});
