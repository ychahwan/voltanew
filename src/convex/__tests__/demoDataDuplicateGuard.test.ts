// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { describe, expect, it } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

const cabinetArgs = (tenantId: Id<"tenants">) => ({
  tenantId,
  kind: "electricity" as const,
  name: "Electricity Cabinet 1",
  code: "EL-001",
  location: "Dora",
  status: "operational" as const,
});

describe("demo data duplicate prevention", () => {
  it("skips additive demo seeding when the demo tenant is already populated", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Dora, Lebanon", createdAt: 1 });
      await ctx.db.insert("cabinets", { ...cabinetArgs(tenantId), tenantId });
      return tenantId;
    });

    await expect(t.query(internal.demoData.demoTenantHasSeedDataInternal, { name: "Dora, Lebanon" })).resolves.toBe(true);
    await expect(t.action(internal.demoData.createAll, { reset: false })).resolves.toMatchObject({ skipped: true });
    await expect(t.run(async (ctx) => ctx.db.query("cabinets").withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId)).collect())).resolves.toHaveLength(1);
  });

  it("rejects inserting a duplicate cabinet code through the internal creation path", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const tenantId = await t.run((ctx) => ctx.db.insert("tenants", { name: "Cabinet duplicate", createdAt: 1 }));
    await t.mutation(internal.cabinets.createInternal, cabinetArgs(tenantId));
    await expect(t.mutation(internal.cabinets.createInternal, cabinetArgs(tenantId))).rejects.toThrow(/already exists/);
  });
});
