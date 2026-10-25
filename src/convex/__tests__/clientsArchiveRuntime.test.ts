// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("client archival authorization and ledger preservation", () => {
  it("denies office operators before archiving a client", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, operatorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const operatorId = await ctx.db.insert("users", {
        role: "office_operator",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        code: "CL-000001",
        name: "Ada",
        address: "Main Street",
        status: "active",
        waived: false,
        balanceDue: 500,
        createdAt: 1,
      });
      return { clientId, operatorId };
    });

    await expect(
      t.withIdentity({ subject: operatorId }).mutation(api.clients.remove, {
        id: clientId,
      }),
    ).rejects.toThrow(/only admins/);
    await expect(
      t.run(async (ctx) => ctx.db.get(clientId)),
    ).resolves.toMatchObject({ status: "active" });
  });

  it("does not let office operators bypass admin-only archival through update", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, operatorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const operatorId = await ctx.db.insert("users", {
        role: "office_operator",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        code: "CL-000002",
        name: "Ada",
        address: "Main Street",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      return { clientId, operatorId };
    });

    await expect(
      t.withIdentity({ subject: operatorId }).mutation(api.clients.update, {
        id: clientId,
        status: "archived",
      }),
    ).rejects.toThrow(/only admins can archive clients/);
    await expect(
      t.run(async (ctx) => ctx.db.get(clientId)),
    ).resolves.toMatchObject({ status: "active" });
  });

  it("does not let office operators reactivate an archived client through update", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, operatorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const operatorId = await ctx.db.insert("users", {
        role: "office_operator",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        code: "CL-000003",
        name: "Ada",
        address: "Main Street",
        status: "archived",
        balanceDue: 0,
        createdAt: 1,
      });
      return { clientId, operatorId };
    });

    await expect(
      t.withIdentity({ subject: operatorId }).mutation(api.clients.update, {
        id: clientId,
        status: "active",
      }),
    ).rejects.toThrow(/only admins can reactivate archived clients/);
    await expect(
      t.run(async (ctx) => ctx.db.get(clientId)),
    ).resolves.toMatchObject({ status: "archived" });
  });

  it("rejects waiver changes in the same mutation that archives a client", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        code: "CL-000005",
        name: "Ada",
        address: "Main Street",
        status: "active",
        waived: false,
        balanceDue: 0,
        createdAt: 1,
      });
      return { clientId, adminId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.clients.update, {
        id: clientId,
        status: "archived",
        waived: true,
      }),
    ).rejects.toThrow(/waivers are unavailable for archived clients/i);
    await expect(t.run((ctx) => ctx.db.get(clientId))).resolves.toMatchObject({
      status: "active",
      waived: false,
    });
  });

  it("allows an authorized tenant admin to reactivate an archived client", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        code: "CL-000004",
        name: "Ada",
        address: "Main Street",
        status: "archived",
        balanceDue: 0,
        createdAt: 1,
      });
      return { clientId, adminId };
    });

    await t.withIdentity({ subject: adminId }).mutation(api.clients.update, {
      id: clientId,
      status: "active",
    });
    await expect(
      t.run(async (ctx) => ctx.db.get(clientId)),
    ).resolves.toMatchObject({ status: "active" });
  });

  it("prevents a tenant admin from archiving another tenant's client", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, adminId } = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const tenantB = await ctx.db.insert("tenants", {
        name: "Tenant B",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId: tenantA,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId: tenantB,
        code: "CL-000001",
        name: "Other tenant client",
        address: "Other Street",
        status: "active",
        waived: false,
        balanceDue: 0,
        createdAt: 1,
      });
      return { clientId, adminId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.clients.remove, {
        id: clientId,
      }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      t.run(async (ctx) => ctx.db.get(clientId)),
    ).resolves.toMatchObject({ status: "active" });
  });

  it("archives an authorized client's account without deleting financial history", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { clientId, adminId, billId, paymentId } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Tenant A",
          createdAt: 1,
        });
        const adminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId,
        });
        const clientId = await ctx.db.insert("clients", {
          tenantId,
          code: "CL-000001",
          name: "Ada",
          address: "Main Street",
          status: "active",
          waived: false,
          balanceDue: 500,
          createdAt: 1,
        });
        const billId = await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year: 2026,
          month: 10,
          total: 500,
          currency: "USD",
          status: "partial",
          lines: [],
          createdAt: 1,
          updatedAt: 1,
        });
        const paymentId = await ctx.db.insert("payments", {
          tenantId,
          clientId,
          billId,
          amount: 200,
          currency: "USD",
          method: "cash",
          status: "approved",
          collectedBy: adminId,
          createdAt: 1,
        });
        return { clientId, adminId, billId, paymentId };
      },
    );

    await t
      .withIdentity({ subject: adminId })
      .mutation(api.clients.remove, { id: clientId });

    await t.run(async (ctx) => {
      expect(await ctx.db.get(clientId)).toMatchObject({
        status: "archived",
        balanceDue: 500,
      });
      expect(await ctx.db.get(billId)).toMatchObject({
        status: "partial",
        total: 500,
      });
      expect(await ctx.db.get(paymentId)).toMatchObject({
        status: "approved",
        amount: 200,
      });
      const events = await ctx.db.query("events").collect();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "client.removed",
        tenantId: (await ctx.db.get(clientId))?.tenantId,
      });
    });
  });
});
