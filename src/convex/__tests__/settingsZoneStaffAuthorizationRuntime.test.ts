// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("keeps zone staffing tenant-scoped and restricted to settings managers", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Staff A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Staff B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const officeA = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const fieldA = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA });
    const collectorA = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
    const collectorB = await ctx.db.insert("users", { role: "collector", tenantId: tenantB, name: "Collector B" });
    const platform = await ctx.db.insert("users", { role: "platform_admin", tenantId: tenantA });

    await ctx.db.insert("settings", {
      tenantId: tenantA,
      currency: "USD",
      defaultCablePrice: 0,
      stationStatus: "operational",
      zones: ["Zone A"],
    });
    await ctx.db.insert("settings", {
      tenantId: tenantB,
      currency: "USD",
      defaultCablePrice: 0,
      stationStatus: "operational",
      zones: ["Zone B"],
    });

    return { tenantA, tenantB, adminA, officeA, fieldA, collectorA, adminB, collectorB, platform };
  });

  const args = { zone: "Zone B", userId: ids.collectorB, kind: "collector" as const, tenantId: ids.tenantB };
  for (const userId of [ids.officeA, ids.fieldA, ids.collectorA]) {
    await expect(t.withIdentity({ subject: userId }).mutation(api.settings.assignZoneStaff, args))
      .rejects.toThrow(/Forbidden/);
  }

  await expect(t.withIdentity({ subject: ids.adminA }).mutation(api.settings.assignZoneStaff, args))
    .rejects.toThrow(/not a configured zone|not found in this tenant/);
  expect(await t.run((ctx) => ctx.db.query("zoneStaffAssignments").collect())).toEqual([]);

  const platform = t.withIdentity({ subject: ids.platform });
  await Promise.all([
    platform.mutation(api.settings.assignZoneStaff, args),
    platform.mutation(api.settings.assignZoneStaff, args),
  ]);
  await t.run(async (ctx) => {
    const assignments = await ctx.db.query("zoneStaffAssignments").collect();
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({
      tenantId: ids.tenantB,
      zone: "Zone B",
      userId: ids.collectorB,
      kind: "collector",
    });
  });

  const tenantAView = await t.withIdentity({ subject: ids.adminA })
    .query(api.settings.zoneStaff, { tenantId: ids.tenantB });
  expect(tenantAView.assignments).toEqual([]);
  expect(tenantAView.staff.map(({ _id }) => _id)).not.toContain(ids.collectorB);
  await expect(t.withIdentity({ subject: ids.officeA }).query(api.settings.zoneStaff, {}))
    .rejects.toThrow(/Forbidden/);
  await expect(t.query(api.settings.zoneStaff, {})).rejects.toThrow(/Not authenticated/);

  await t.run(async (ctx) => {
    expect(await ctx.db.query("zoneStaffAssignments").collect()).toMatchObject([
      { tenantId: ids.tenantB, userId: ids.collectorB, zone: "Zone B" },
    ]);
  });
});
