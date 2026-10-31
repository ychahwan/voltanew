// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("network topology cabinet summaries", () => {
  it("returns bounded switch amperage and distinct authorized customer counts", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Topology", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Topology client",
        address: "Site",
        code: "CL-TOPOLOGY",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Topology cabinet",
        code: "EL-TOPOLOGY",
        location: "Site",
        status: "operational",
      });
      await ctx.db.insert("switches", {
        tenantId,
        clientId,
        cabinetId,
        code: "SW-1",
        cableCode: "WIRE-1",
        type: "10A",
        billingMode: "fixed",
        status: "active",
      });
      await ctx.db.insert("switches", {
        tenantId,
        clientId,
        cabinetId,
        code: "SW-2",
        cableCode: "WIRE-2",
        type: "15A-3Φ",
        billingMode: "fixed",
        status: "suspended",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        clientId,
        cabinetId,
        code: "TVC-1",
        status: "active",
      });
      return { adminId, cabinetId };
    });

    const result = await t.withIdentity({ subject: adminId }).query(
      api.cabinets.topologyStatsPage,
      { paginationOpts: { numItems: 8, cursor: null } },
    );
    expect(result.page).toEqual([
      {
        cabinetId,
        amperage: 25,
        switchCount: 2,
        customerCount: 1,
      },
    ]);

    const foreignTenant = await t.run(async (ctx) =>
      ctx.db.insert("tenants", { name: "Other", createdAt: 2 }),
    );
    const foreignAdmin = await t.run(async (ctx) =>
      ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenant }),
    );
    await expect(
      t.withIdentity({ subject: foreignAdmin }).query(
        api.cabinets.topologyStatsPage,
        { paginationOpts: { numItems: 8, cursor: null } },
      ),
    ).resolves.toMatchObject({ page: [], isDone: true });
  });

  it("fails closed when a cabinet exceeds the per-cabinet asset bound", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Bounded", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Many devices",
        address: "Site",
        code: "CL-MANY",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Bounded cabinet",
        code: "EL-BOUNDED",
        location: "Site",
        status: "operational",
      });
      for (let index = 0; index <= 100; index += 1) {
        await ctx.db.insert("switches", {
          tenantId,
          clientId,
          cabinetId,
          code: `SW-${index}`,
          cableCode: `WIRE-${index}`,
          type: "10A",
          billingMode: "fixed",
          status: "active",
        });
      }
      return { adminId, cabinetId };
    });

    const result = await t.withIdentity({ subject: adminId }).query(
      api.cabinets.topologyStatsPage,
      { paginationOpts: { numItems: 8, cursor: null } },
    );
    expect(result.page).toEqual([
      { cabinetId, amperage: null, switchCount: null, customerCount: null },
    ]);
  });
});
