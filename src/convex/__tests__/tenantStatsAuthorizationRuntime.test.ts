// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const tenantB = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 2,
    });
    const platformAdmin = await ctx.db.insert("users", {
      role: "platform_admin",
    });
    const tenantAdmin = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantA,
    });
    await ctx.db.insert("clients", {
      tenantId: tenantA,
      name: "Client A",
      address: "Address A",
      code: "CL-A",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    await ctx.db.insert("clients", {
      tenantId: tenantB,
      name: "Client B",
      address: "Address B",
      code: "CL-B",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    return { tenantA, tenantB, platformAdmin, tenantAdmin };
  });
  return { t, ...ids };
}

describe("tenant statistics authorization through public Convex endpoint", () => {
  it("denies unauthenticated and tenant-admin attempts before exposing cross-tenant counts", async () => {
    const { t, tenantB, tenantAdmin } = await setup();

    await expect(t.query(api.tenantAdmin.stats, { tenantId: tenantB }))
      .rejects.toThrow(/Not authenticated/);
    await expect(t.withIdentity({ subject: tenantAdmin }).query(api.tenantAdmin.stats, {
      tenantId: tenantB,
    })).rejects.toThrow(/platform admins only/);
  });

  it("returns only records from the explicitly selected tenant to platform admins", async () => {
    const { t, tenantA, tenantB, platformAdmin } = await setup();
    const admin = t.withIdentity({ subject: platformAdmin });

    await expect(admin.query(api.tenantAdmin.stats, { tenantId: tenantA }))
      .resolves.toMatchObject({ name: "Tenant A", counts: { clients: 1 } });
    await expect(admin.query(api.tenantAdmin.stats, { tenantId: tenantB }))
      .resolves.toMatchObject({ name: "Tenant B", counts: { clients: 1 } });
  });
});
