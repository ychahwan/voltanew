// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { LIMITS } from "../../lib/limits";

async function createAdmin(t: ReturnType<typeof convexTest>) {
  return await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Client validation tenant",
      createdAt: 1,
    });
    const adminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    return { tenantId, adminId };
  });
}

describe("client profile server validation", () => {
  it("rejects blank and oversized required fields without reserving a code", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { adminId, tenantId } = await createAdmin(t);
    const asAdmin = t.withIdentity({ subject: adminId });

    await expect(
      asAdmin.mutation(api.clients.create, { name: "  ", address: "Main" }),
    ).rejects.toThrow(/Client name is required/);
    await expect(
      asAdmin.mutation(api.clients.create, {
        name: "A".repeat(LIMITS.name + 1),
        address: "Main",
      }),
    ).rejects.toThrow(/Client name must be/);
    await expect(
      asAdmin.mutation(api.clients.create, { name: "Ada", address: "  " }),
    ).rejects.toThrow(/Address is required/);

    await expect(
      t.run(async (ctx) =>
        ctx.db
          .query("clients")
          .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
          .collect(),
      ),
    ).resolves.toHaveLength(0);
    await expect(
      t.run(async (ctx) =>
        ctx.db
          .query("counters")
          .withIndex("by_key", (q) => q.eq("key", `${tenantId}:client_code`))
          .collect(),
      ),
    ).resolves.toHaveLength(0);
  });

  it("trims valid profiles and normalizes blank optional fields", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { adminId } = await createAdmin(t);

    const clientId = await t
      .withIdentity({ subject: adminId })
      .mutation(api.clients.create, {
        name: "  Ada  ",
        family: "  Lovelace ",
        address: "  Main Street ",
        building: "   ",
        street: "  First Street  ",
        phone: " 03-123456 ",
      });

    const created = await t.run(async (ctx) => ctx.db.get(clientId));
    expect(created).toMatchObject({
      name: "Ada",
      family: "Lovelace",
      address: "Main Street",
      street: "First Street",
      phone: "+9613123456",
    });
    expect(created).not.toHaveProperty("building");
  });

  it("rejects invalid profile updates and stores normalized optional clears", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { adminId, tenantId } = await createAdmin(t);
    const clientId = await t.run(async (ctx) =>
      ctx.db.insert("clients", {
        tenantId,
        code: "CL-000001",
        name: "Ada",
        family: "Lovelace",
        address: "Main Street",
        building: "Block A",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      }),
    );
    const asAdmin = t.withIdentity({ subject: adminId });

    await expect(
      asAdmin.mutation(api.clients.update, { id: clientId, name: "  " }),
    ).rejects.toThrow(/Client name is required/);
    await expect(
      asAdmin.mutation(api.clients.update, {
        id: clientId,
        address: "A".repeat(LIMITS.address + 1),
      }),
    ).rejects.toThrow(/Address must be/);
    await expect(
      asAdmin.mutation(api.clients.update, { id: clientId, phone: "123" }),
    ).rejects.toThrow(/Invalid phone number format/);

    await asAdmin.mutation(api.clients.update, {
      id: clientId,
      family: "   ",
      building: "   ",
    });
    const updated = await t.run(async (ctx) => ctx.db.get(clientId));
    expect(updated).toMatchObject({
      name: "Ada",
      address: "Main Street",
    });
    expect(updated).not.toHaveProperty("family");
    expect(updated).not.toHaveProperty("building");
  });

  it("validates internal creation and demo batches before reserving client codes", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    const { tenantId } = await createAdmin(t);

    await expect(
      t.mutation(internal.clients.createInternal, {
        tenantId,
        name: "  ",
        address: "Main",
      }),
    ).rejects.toThrow(/Client name is required/);
    await expect(
      t.mutation(internal.demoData.insertClientBatch, {
        rows: [
          { tenantId, name: "Valid", address: "Main" },
          {
            tenantId,
            name: "Invalid",
            address: "A".repeat(LIMITS.address + 1),
          },
        ],
      }),
    ).rejects.toThrow(/Address must be/);

    await expect(
      t.run(async (ctx) =>
        ctx.db
          .query("counters")
          .withIndex("by_key", (q) => q.eq("key", `${tenantId}:client_code`))
          .collect(),
      ),
    ).resolves.toHaveLength(0);

    const ids = await t.mutation(internal.demoData.insertClientBatch, {
      rows: [{ tenantId, name: "  Batch Client ", address: "  Main Road " }],
    });
    await expect(
      t.run(async (ctx) => ctx.db.get(ids[0]!)),
    ).resolves.toMatchObject({
      name: "Batch Client",
      address: "Main Road",
    });
  });
});
