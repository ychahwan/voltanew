// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { billPeriodAnalyticsTrigger } from "../financialAggregates";
import schema from "../schema";
import { modules } from "../test.setup";

it("rejects a bill aggregate write whose linked client belongs to another tenant", async () => {
  const t = convexTest(schema, modules);
  const bill = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Bill aggregate tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId,
      name: "Foreign client",
      address: "Other",
      code: "CL-AGGREGATE-FOREIGN",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const billId = await ctx.db.insert("bills", {
      tenantId,
      clientId: foreignClientId,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    return await ctx.db.get(billId);
  });

  if (!bill) throw new Error("Expected test bill");
  await expect(t.run((ctx) => billPeriodAnalyticsTrigger(ctx, {
    id: bill._id,
    oldDoc: null,
    newDoc: bill,
    operation: "insert",
  }))).rejects.toThrow(/inconsistent client relationship/);
});
