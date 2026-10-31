// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema, { type Role } from "../schema";
import { modules } from "../test.setup";

async function fixture(callerRole: Role = "office_operator") {
  const t = convexTest(schema, modules);
  const records = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const tenantB = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 2,
    });
    const callerId = await ctx.db.insert("users", {
      tenantId: tenantA,
      role: callerRole,
    });
    const customerA = await ctx.db.insert("users", {
      tenantId: tenantA,
      role: "customer",
    });
    const customerB = await ctx.db.insert("users", {
      tenantId: tenantB,
      role: "customer",
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA,
      name: "Client A",
      address: "Address A",
      code: "CL-UNLINK-A",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
      userId: customerA,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB,
      name: "Client B",
      address: "Address B",
      code: "CL-UNLINK-B",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
      userId: customerB,
    });
    return {
      tenantA,
      tenantB,
      callerId,
      clientA,
      clientB,
      customerA,
      customerB,
    };
  });
  return { t, records };
}

describe("client portal unlink authorization", () => {
  it("rejects unauthenticated callers without changing account links", async () => {
    const { t, records } = await fixture();

    await expect(
      t.mutation(api.clients.unlinkUser, { id: records.clientA }),
    ).rejects.toThrow(/not authenticated/i);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(records.clientA))?.userId).toBe(
        records.customerA,
      );
    });
  });

  it.each(["collector", "field_operator", "customer"] as const)(
    "denies %s callers before unlinking a portal account",
    async (role) => {
      const { t, records } = await fixture(role);

      await expect(
        t
          .withIdentity({ subject: records.callerId })
          .mutation(api.clients.unlinkUser, {
            id: records.clientA,
          }),
      ).rejects.toThrow(/Forbidden/);
      await t.run(async (ctx) => {
        expect((await ctx.db.get(records.clientA))?.userId).toBe(
          records.customerA,
        );
        expect(
          await ctx.db
            .query("events")
            .withIndex("by_tenant_type", (q) =>
              q
                .eq("tenantId", records.tenantA)
                .eq("type", "client.portal_unlinked"),
            )
            .collect(),
        ).toHaveLength(0);
      });
    },
  );

  it("does not let a tenant operator unlink an account in another tenant", async () => {
    const { t, records } = await fixture();

    await expect(
      t
        .withIdentity({ subject: records.callerId })
        .mutation(api.clients.unlinkUser, {
          id: records.clientB,
        }),
    ).rejects.toThrow(/wrong tenant/i);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(records.clientB))?.userId).toBe(
        records.customerB,
      );
      expect(
        await ctx.db
          .query("events")
          .withIndex("by_tenant_type", (q) =>
            q
              .eq("tenantId", records.tenantB)
              .eq("type", "client.portal_unlinked"),
          )
          .collect(),
      ).toHaveLength(0);
    });
  });

  it("unlinks only the selected client and records an actor-attributed event", async () => {
    const { t, records } = await fixture();

    await t
      .withIdentity({ subject: records.callerId })
      .mutation(api.clients.unlinkUser, {
        id: records.clientA,
      });
    await t.run(async (ctx) => {
      expect((await ctx.db.get(records.clientA))?.userId).toBeUndefined();
      expect((await ctx.db.get(records.clientB))?.userId).toBe(
        records.customerB,
      );
      const events = await ctx.db
        .query("events")
        .withIndex("by_tenant_type", (q) =>
          q
            .eq("tenantId", records.tenantA)
            .eq("type", "client.portal_unlinked"),
        )
        .collect();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorId: records.callerId,
        clientId: records.clientA,
        entityId: records.clientA,
      });
    });
  });

  it("rejects an already-unlinked client without a misleading event", async () => {
    const { t, records } = await fixture();
    await t.run(async (ctx) => {
      await ctx.db.patch(records.clientA, { userId: undefined });
    });

    await expect(
      t
        .withIdentity({ subject: records.callerId })
        .mutation(api.clients.unlinkUser, {
          id: records.clientA,
        }),
    ).rejects.toThrow(/no linked portal user/i);
    await t.run(async (ctx) => {
      expect(
        await ctx.db
          .query("events")
          .withIndex("by_tenant_type", (q) =>
            q
              .eq("tenantId", records.tenantA)
              .eq("type", "client.portal_unlinked"),
          )
          .collect(),
      ).toHaveLength(0);
    });
  });
});
