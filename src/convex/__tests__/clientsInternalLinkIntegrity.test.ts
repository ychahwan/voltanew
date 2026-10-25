// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("internal client portal linking integrity", () => {
  it("links only a same-tenant customer and never changes account identity", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, clientId, customerId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Link tenant",
        createdAt: 1,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Dora",
        address: "Address",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const customerId = await ctx.db.insert("users", {
        tenantId,
        role: "customer",
        phone: "+9613111105",
      });
      return { tenantId, clientId, customerId };
    });

    await t.mutation(internal.clients.linkUserInternal, {
      clientId,
      userId: customerId,
    });
    await t.run(async (ctx) => {
      const client = await ctx.db.get(clientId);
      const customer = await ctx.db.get(customerId);
      expect(client?.userId).toBe(customerId);
      expect(customer?.tenantId).toBe(tenantId);
      expect(customer?.role).toBe("customer");
    });
  });

  it("rejects foreign-tenant and staff identities without changing either record", async () => {
    const t = convexTest(schema, modules);
    const records = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Destination",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign",
        createdAt: 2,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Client",
        address: "Address",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const foreignCustomerId = await ctx.db.insert("users", {
        tenantId: foreignTenantId,
        role: "customer",
      });
      const staffId = await ctx.db.insert("users", {
        tenantId,
        role: "office_operator",
      });
      return {
        tenantId,
        clientId,
        foreignTenantId,
        foreignCustomerId,
        staffId,
      };
    });

    await expect(
      t.mutation(internal.clients.linkUserInternal, {
        clientId: records.clientId,
        userId: records.foreignCustomerId,
      }),
    ).rejects.toThrow(/already belong to this tenant/);
    await expect(
      t.mutation(internal.clients.linkUserInternal, {
        clientId: records.clientId,
        userId: records.staffId,
      }),
    ).rejects.toThrow(/already belong to this tenant/);

    await t.run(async (ctx) => {
      expect((await ctx.db.get(records.clientId))?.userId).toBeUndefined();
      expect((await ctx.db.get(records.foreignCustomerId))?.tenantId).toBe(
        records.foreignTenantId,
      );
      expect((await ctx.db.get(records.staffId))?.role).toBe("office_operator");
      expect(records.tenantId).not.toBe(records.foreignTenantId);
    });
  });

  it("rejects linking one portal identity to a second client", async () => {
    const t = convexTest(schema, modules);
    const { clientIds, customerId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Duplicate link",
        createdAt: 1,
      });
      const clientIds: Id<"clients">[] = [];
      for (let index = 0; index < 2; index += 1) {
        clientIds.push(
          await ctx.db.insert("clients", {
            tenantId,
            name: `Client ${index}`,
            address: "Address",
            code: `CL-00000${index + 1}`,
            status: "active",
            balanceDue: 0,
            createdAt: index + 1,
          }),
        );
      }
      const customerId = await ctx.db.insert("users", {
        tenantId,
        role: "customer",
      });
      await ctx.db.patch(clientIds[0], { userId: customerId });
      return { clientIds, customerId };
    });

    await expect(
      t.mutation(internal.clients.linkUserInternal, {
        clientId: clientIds[1],
        userId: customerId,
      }),
    ).rejects.toThrow(/already linked to another client/);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(clientIds[0]))?.userId).toBe(customerId);
      expect((await ctx.db.get(clientIds[1]))?.userId).toBeUndefined();
    });
  });
});
