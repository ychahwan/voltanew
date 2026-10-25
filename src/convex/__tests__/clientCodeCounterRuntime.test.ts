// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("tenant client-code allocation", () => {
  it("uses the indexed legacy high-water mark and allocates concurrent and batch codes uniquely", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    const { adminId, tenantId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Client code tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      for (let index = 1; index <= 2_000; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Test",
          code: `CL-${String(index).padStart(6, "0")}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      return { adminId, tenantId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.clients.nextCode, {})).resolves.toBe("CL-002001");

    const createdIds = await Promise.all([
      asAdmin.mutation(api.clients.create, { name: "New One", address: "Test" }),
      asAdmin.mutation(api.clients.create, { name: "New Two", address: "Test" }),
    ]);
    const batchIds = await t.mutation(internal.demoData.insertClientBatch, {
      rows: [
        { tenantId, name: "Batch One", address: "Test" },
        { tenantId, name: "Batch Two", address: "Test" },
      ],
    });
    const createdCodes = await t.run(async (ctx) => {
      const rows = await Promise.all([...createdIds, ...batchIds].map((id) => ctx.db.get(id)));
      return rows.map((row) => row?.code).sort();
    });

    expect(createdCodes).toEqual(["CL-002001", "CL-002002", "CL-002003", "CL-002004"]);
  });

  it("fails closed when the highest legacy CL code is not a safe numeric sequence", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Needs review", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      await ctx.db.insert("clients", {
        tenantId,
        name: "Legacy client",
        address: "Test",
        code: "CL-UNKNOWN",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      return { adminId };
    });

    await expect(t.withIdentity({ subject: adminId }).mutation(api.clients.create, {
      name: "Should not allocate",
      address: "Test",
    })).rejects.toThrow(/requires review/);
  });
});
