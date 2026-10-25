// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { expect, it } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("validates seed reading ownership, attribution, period, uniqueness, and meter values", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "readingPeriodCounts");
  const fixture = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Reading seed tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Reading client", address: "Test", code: "CL-READING-SEED",
      status: "active", balanceDue: 0, createdAt: 1,
    });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId, name: "Foreign client", address: "Other",
      code: "CL-READING-SEED-FOREIGN", status: "active", balanceDue: 0, createdAt: 2,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId, kind: "electricity", name: "Reading cabinet", code: "EL-READING-SEED",
      location: "Test", status: "operational",
    });
    const switchId = await ctx.db.insert("switches", {
      tenantId, cabinetId, clientId, code: "SW-READING-SEED", cableCode: "CB-READING-SEED",
      type: "10A", billingMode: "consumption", status: "active",
    });
    const foreignSwitchId = await ctx.db.insert("switches", {
      tenantId: foreignTenantId,
      cabinetId: await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId, kind: "electricity", name: "Foreign cabinet",
        code: "EL-READING-SEED-FOREIGN", location: "Other", status: "operational",
      }),
      clientId: foreignClientId,
      code: "SW-READING-SEED-FOREIGN",
      cableCode: "CB-READING-SEED-FOREIGN",
      type: "10A", billingMode: "consumption", status: "active",
    });
    return { tenantId, adminId, customerId, clientId, foreignClientId, switchId, foreignSwitchId };
  });

  const record = (overrides: Partial<{
    tenantId: typeof fixture.tenantId;
    switchId: typeof fixture.switchId;
    clientId: typeof fixture.clientId;
    year: number;
    month: number;
    prevValue: number;
    currValue: number;
    recordedBy: typeof fixture.adminId;
  }> = {}) => t.mutation(internal.readings.recordInternal, {
    tenantId: fixture.tenantId,
    switchId: fixture.switchId,
    clientId: fixture.clientId,
    year: 2026,
    month: 10,
    prevValue: 10_250,
    currValue: 10_370,
    recordedBy: fixture.adminId,
    ...overrides,
  });

  await expect(record({ switchId: fixture.foreignSwitchId })).rejects.toThrow(/relationship is inconsistent/);
  await expect(record({ clientId: fixture.foreignClientId })).rejects.toThrow(/relationship is inconsistent/);
  await expect(record({ recordedBy: fixture.customerId })).rejects.toThrow(/Forbidden/);
  await expect(record({ month: 13 })).rejects.toThrow(/Invalid reading period/);
  await expect(record({ prevValue: -1 })).rejects.toThrow(/safe non-negative integers/);
  await expect(record({ currValue: 10_249 })).rejects.toThrow(/safe non-negative integers/);

  const readingId = await record();
  await expect(record()).rejects.toThrow(/already exists/);
  await expect(t.run((ctx) => ctx.db.get(readingId))).resolves.toMatchObject({
    tenantId: fixture.tenantId,
    switchId: fixture.switchId,
    clientId: fixture.clientId,
    prevValue: 10_250,
    currValue: 10_370,
    kwh: 120,
  });
});
