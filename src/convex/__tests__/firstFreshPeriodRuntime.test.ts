// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

describe("first unused bill period", () => {
  it("checks indexed candidate periods without reading tenant bill history", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Scale tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Scale test client",
        address: "Test",
        code: "SCALE-1",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth() + 1;
      const statuses = ["open", "partial", "paid", "void"] as const;

      // A large historical bill set must not affect the bounded period lookup.
      for (let index = 0; index < 2_000; index += 1) {
        await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year: 2020,
          month: 1,
          currency: "USD",
          lines: [],
          total: 100,
          status: statuses[index % statuses.length]!,
          createdAt: index,
          updatedAt: index,
        });
      }
      for (const status of statuses) {
        await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year,
          month,
          currency: "USD",
          lines: [],
          total: 100,
          status,
          createdAt: 3_000,
          updatedAt: 3_000,
        });
      }
      return { adminId };
    });

    const result = await t.withIdentity({ subject: adminId }).query(api.bills.firstFreshPeriod, {});
    const nextMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
    expect(result).toEqual({ year: nextMonth.getFullYear(), month: nextMonth.getMonth() + 1 });
  });
});
