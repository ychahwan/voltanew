// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import type { Doc } from "../_generated/dataModel";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "cabinetCounts");
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
    const user = async (role: Doc<"users">["role"], tenantId: typeof tenantA) =>
      ctx.db.insert("users", { role, tenantId });
    const tenantAdmin = await user("tenant_admin", tenantA);
    const fieldOperator = await user("field_operator", tenantA);
    const officeOperator = await user("office_operator", tenantA);
    const collector = await user("collector", tenantA);
    const customer = await user("customer", tenantA);
    const foreignAdmin = await user("tenant_admin", tenantB);
    const cabinetA = await ctx.db.insert("cabinets", {
      tenantId: tenantA,
      kind: "electricity",
      name: "North cabinet",
      code: "EL-001",
      location: "North street",
      status: "operational",
      gpsLat: 33.9,
      gpsLng: 35.5,
    });
    const cabinetB = await ctx.db.insert("cabinets", {
      tenantId: tenantB,
      kind: "electricity",
      name: "Foreign cabinet",
      code: "EL-001",
      location: "South street",
      status: "operational",
      gpsLat: 33.8,
      gpsLng: 35.4,
    });
    return {
      tenantA,
      tenantB,
      tenantAdmin,
      fieldOperator,
      officeOperator,
      collector,
      customer,
      foreignAdmin,
      cabinetA,
      cabinetB,
    };
  });
  return { t, ids };
}

describe("cabinets.setGpsLocation", () => {
  it("can list location targets without per-cabinet device counts", async () => {
    const { t, ids } = await fixture();
    const result = await t.withIdentity({ subject: ids.tenantAdmin }).query(api.cabinets.directoryPage, {
      paginationOpts: { numItems: 10, cursor: null },
      kind: "electricity",
      includeDeviceCounts: false,
    });
    expect(result.page).toHaveLength(1);
    expect(result.page[0]).toMatchObject({
      _id: ids.cabinetA,
      gpsLat: 33.9,
      gpsLng: 35.5,
      deviceCount: null,
      deviceCountExact: false,
      deviceCountAvailable: false,
    });
  });

  it.each([
    ["tenant admin", "tenantAdmin"],
    ["field operator", "fieldOperator"],
  ] as const)("lets a %s save cabinet coordinates and records the actor", async (_label, key) => {
    const { t, ids } = await fixture();
    await t.withIdentity({ subject: ids[key] }).mutation(api.cabinets.setGpsLocation, {
      id: ids.cabinetA,
      gpsLat: 33.8938,
      gpsLng: 35.5018,
    });

    await expect(t.run((ctx) => ctx.db.get(ids.cabinetA))).resolves.toMatchObject({
      gpsLat: 33.8938,
      gpsLng: 35.5018,
    });
    const events = await t.run((ctx) =>
      ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", ids.tenantA)).collect(),
    );
    expect(events).toContainEqual(expect.objectContaining({
      type: "cabinet.gps_updated",
      entityId: ids.cabinetA,
      actorId: ids[key],
      summary: "GPS location updated for cabinet EL-001",
    }));
  });

  it.each(["officeOperator", "collector", "customer"] as const)(
    "denies %s without changing coordinates or writing history",
    async (key) => {
      const { t, ids } = await fixture();
      await expect(
        t.withIdentity({ subject: ids[key] }).mutation(api.cabinets.setGpsLocation, {
          id: ids.cabinetA,
          gpsLat: 34,
          gpsLng: 36,
        }),
      ).rejects.toThrow(/Forbidden/);
      await expect(t.run((ctx) => ctx.db.get(ids.cabinetA))).resolves.toMatchObject({
        gpsLat: 33.9,
        gpsLng: 35.5,
      });
      await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
    },
  );

  it("rejects unauthenticated and cross-tenant cabinet writes", async () => {
    const { t, ids } = await fixture();
    await expect(t.mutation(api.cabinets.setGpsLocation, {
      id: ids.cabinetA,
      gpsLat: 34,
      gpsLng: 36,
    })).rejects.toThrow(/Not authenticated/);
    await expect(
      t.withIdentity({ subject: ids.foreignAdmin }).mutation(api.cabinets.setGpsLocation, {
        id: ids.cabinetA,
        gpsLat: 34,
        gpsLng: 36,
      }),
    ).rejects.toThrow(/not found/);
    await expect(t.run((ctx) => ctx.db.get(ids.cabinetA))).resolves.toMatchObject({
      gpsLat: 33.9,
      gpsLng: 35.5,
    });
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
  });

  it.each([
    [90.1, 0],
    [-90.1, 0],
    [0, 180.1],
    [0, -180.1],
  ])("rejects invalid coordinates %s, %s before writing", async (gpsLat, gpsLng) => {
    const { t, ids } = await fixture();
    await expect(
      t.withIdentity({ subject: ids.fieldOperator }).mutation(api.cabinets.setGpsLocation, {
        id: ids.cabinetA,
        gpsLat,
        gpsLng,
      }),
    ).rejects.toThrow(/valid latitude and longitude/);
    await expect(t.run((ctx) => ctx.db.get(ids.cabinetA))).resolves.toMatchObject({
      gpsLat: 33.9,
      gpsLng: 35.5,
    });
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
  });

  it("does not create duplicate history when coordinates are unchanged", async () => {
    const { t, ids } = await fixture();
    await t.withIdentity({ subject: ids.fieldOperator }).mutation(api.cabinets.setGpsLocation, {
      id: ids.cabinetA,
      gpsLat: 33.9,
      gpsLng: 35.5,
    });
    await expect(t.run((ctx) => ctx.db.query("events").collect())).resolves.toEqual([]);
  });
});
