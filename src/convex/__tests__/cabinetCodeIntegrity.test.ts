// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

function cabinetArgs(code = "EL-001") {
  return {
    kind: "electricity" as const,
    name: "Electricity cabinet",
    code,
    location: "Station",
  };
}

describe("public cabinet code integrity", () => {
  it("rejects duplicate normalized codes inside one tenant without adding a row", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { tenantId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Original",
        code: "EL-001",
        location: "Station",
        status: "operational",
      });
      return { tenantId, adminId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.cabinets.create, {
        ...cabinetArgs(" el-001 "),
      }),
    ).rejects.toThrow(/Cabinet code EL-001 already exists/);

    await expect(
      t.run((ctx) => ctx.db.query("cabinets").withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId)).collect()),
    ).resolves.toHaveLength(1);
  });

  it("allows the same code in a different tenant", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { secondAdminId, secondTenantId } = await t.run(async (ctx) => {
      const firstTenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const secondTenantId = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      const secondAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: secondTenantId });
      await ctx.db.insert("cabinets", {
        tenantId: firstTenantId,
        kind: "electricity",
        name: "Tenant A cabinet",
        code: "EL-001",
        location: "Station A",
        status: "operational",
      });
      return { secondAdminId, secondTenantId };
    });

    const createdId = await t.withIdentity({ subject: secondAdminId }).mutation(
      api.cabinets.create,
      cabinetArgs("EL-001"),
    );

    await expect(t.run((ctx) => ctx.db.get(createdId))).resolves.toMatchObject({
      tenantId: secondTenantId,
      code: "EL-001",
    });
    await expect(
      t.run((ctx) => ctx.db.query("cabinets").withIndex("by_tenant_code", (q) => q.eq("tenantId", secondTenantId)).collect()),
    ).resolves.toHaveLength(1);
  });

  it("serializes concurrent same-tenant attempts for one code", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { tenantId, firstAdminId, secondAdminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const firstAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const secondAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      return { tenantId, firstAdminId, secondAdminId };
    });
    const first = t.withIdentity({ subject: firstAdminId }).mutation(api.cabinets.create, cabinetArgs());
    const second = t.withIdentity({ subject: secondAdminId }).mutation(api.cabinets.create, cabinetArgs(" el-001 "));

    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toHaveLength(1);
    await expect(
      t.run((ctx) => ctx.db.query("cabinets").withIndex("by_tenant_code", (q) => q.eq("tenantId", tenantId)).collect()),
    ).resolves.toHaveLength(1);
  });
});
