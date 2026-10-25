// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { modules } from "../test.setup";
import schema from "../schema";

describe("demo data seed authorization and scope", () => {
  it.each(["office_operator", "field_operator", "collector", "customer"] as const)(
    "denies %s before writing demo records",
    async (role) => {
      const t = convexTest(schema, modules);
      aggregate.register(t, "clientCounts");
      aggregate.register(t, "cabinetCounts");
      aggregate.register(t, "paymentTotals");
      aggregate.register(t, "tvCableCounts");
      aggregate.register(t, "switchCounts");
      aggregate.register(t, "readingPeriodCounts");
      migrations.register(t);
      const { tenantId, userId } = await t.run(async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", { name: "Seed tenant", createdAt: 1 });
        const userId = await ctx.db.insert("users", { role, tenantId });
        return { tenantId, userId };
      });

      await expect(t.withIdentity({ subject: userId }).mutation(api.seed.demoData, {}))
        .rejects.toThrow(/requires one of/);
      const rows = await t.run(async (ctx) => ({
        cabinets: await ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
        clients: await ctx.db.query("clients").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
        bills: await ctx.db.query("bills").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).collect(),
      }));
      expect(rows).toEqual({ cabinets: [], clients: [], bills: [] });
    },
  );

  it("seeds only the active tenant and remains idempotent", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    aggregate.register(t, "paymentTotals");
    aggregate.register(t, "tvCableCounts");
    aggregate.register(t, "switchCounts");
    aggregate.register(t, "readingPeriodCounts");
    migrations.register(t);
    const { tenantA, tenantB, adminA, adminB } = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", { name: "Seed tenant A", createdAt: 1 });
      const tenantB = await ctx.db.insert("tenants", { name: "Seed tenant B", createdAt: 1 });
      const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
      const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
      return { tenantA, tenantB, adminA, adminB };
    });

    const asAdminA = t.withIdentity({ subject: adminA });
    await expect(asAdminA.mutation(api.seed.demoData, {})).resolves.toMatchObject({ seeded: true });
    await expect(asAdminA.mutation(api.seed.demoData, {})).resolves.toEqual({ seeded: false });
    await expect(t.withIdentity({ subject: adminB }).mutation(api.seed.demoData, {}))
      .resolves.toMatchObject({ seeded: true });

    const counts = await t.run(async (ctx) => ({
      tenantACabinets: await ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantA)).collect(),
      tenantBCabinets: await ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", tenantB)).collect(),
      tenantABills: await ctx.db.query("bills").withIndex("by_tenant", (q) => q.eq("tenantId", tenantA)).collect(),
      tenantBBills: await ctx.db.query("bills").withIndex("by_tenant", (q) => q.eq("tenantId", tenantB)).collect(),
    }));
    expect(counts.tenantACabinets).toHaveLength(2);
    expect(counts.tenantBCabinets).toHaveLength(2);
    expect(counts.tenantABills).toHaveLength(3);
    expect(counts.tenantBBills).toHaveLength(3);
    expect(counts.tenantACabinets.every((row) => row.tenantId === tenantA)).toBe(true);
    expect(counts.tenantBCabinets.every((row) => row.tenantId === tenantB)).toBe(true);
  });
});
