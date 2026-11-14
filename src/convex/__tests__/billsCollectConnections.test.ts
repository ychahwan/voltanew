// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("includes the searched client's switch and cabinet labels in the collector worklist", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "George",
      family: "Khalil",
      address: "Dora",
      code: "CL-COLLECT-LINK",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "Dora Main Cabinet",
      code: "EL-DORA-01",
      location: "Dora",
      status: "operational",
    });
    await ctx.db.insert("switches", {
      tenantId,
      cabinetId,
      clientId,
      code: "SW-GEORGE-01",
      cableCode: "CB-01",
      type: "10A",
      billingMode: "consumption",
      status: "active",
    });
    await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2026,
      month: 11,
      currency: "USD",
      lines: [],
      total: 1_000,
      number: 1,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    return { adminId };
  });

  const result = await t.withIdentity({ subject: ids.adminId }).query(api.bills.listCollect, {
    year: 2026,
    month: 11,
    q: "George",
    paginationOpts: { numItems: 25, cursor: null },
  });

  expect(result.page[0]).toMatchObject({
    client: { name: "George", family: "Khalil" },
    connections: [
      {
        kind: "electricity",
        code: "SW-GEORGE-01",
        type: "10A",
        cabinetCode: "EL-DORA-01",
        cabinetName: "Dora Main Cabinet",
      },
    ],
    connectionCount: 1,
  });
});
