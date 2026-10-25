// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("meter worksheet pagination", () => {
  it("bounds and orders consumption-switch pages with tenant-safe period readings", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Worksheet tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const collectorId = await ctx.db.insert("users", {
        role: "collector",
        tenantId,
        name: "Route Collector",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Worksheet client",
        address: "Test",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Electricity Cabinet",
        code: "EL-1",
        location: "Test site",
        zone: "North",
        status: "operational",
      });
      const switches: Id<"switches">[] = [];
      for (let index = 0; index < 60; index += 1) {
        switches.push(await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: `SW-${String(index).padStart(3, "0")}`,
          cableCode: `ELC-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "active",
        }));
      }
      await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId,
        code: "SW-FIXED",
        cableCode: "ELC-FIXED",
        type: "10A",
        billingMode: "fixed",
        status: "active",
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "electricity",
        name: "Foreign cabinet",
        code: "EL-X",
        location: "Other site",
        status: "operational",
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Elsewhere",
        code: "CL-X",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      await ctx.db.insert("switches", {
        tenantId: foreignTenantId,
        cabinetId: foreignCabinetId,
        clientId: foreignClientId,
        code: "SW-FOREIGN",
        cableCode: "ELC-FOREIGN",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("zoneStaffAssignments", {
        tenantId,
        userId: collectorId,
        zone: "North",
        kind: "collector",
        createdAt: 1,
      });
      await ctx.db.insert("readings", {
        tenantId,
        switchId: switches[0]!,
        clientId,
        year: 2026,
        month: 9,
        prevValue: 100,
        currValue: 200,
        kwh: 100,
        recordedBy: adminId,
        createdAt: 1,
      });
      await ctx.db.insert("readings", {
        tenantId,
        switchId: switches[0]!,
        clientId,
        year: 2026,
        month: 10,
        prevValue: 200,
        currValue: 250,
        kwh: 50,
        recordedBy: adminId,
        createdAt: 2,
      });
      return { adminId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.readings.worksheet, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(first.page).toHaveLength(25);
    expect(first.isDone).toBe(false);
    expect(first.page.map((row) => row.switchCode)).toEqual(
      Array.from({ length: 25 }, (_, index) => `SW-${String(index).padStart(3, "0")}`),
    );
    expect(first.page[0]).toMatchObject({
      clientName: "Worksheet client",
      clientCode: "CL-000001",
      zone: "North",
      collectors: ["Route Collector"],
      prevValue: 200,
      currValue: 250,
      kwh: 50,
    });

    const second = await asAdmin.query(api.readings.worksheet, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 25, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(25);
    expect(second.page[0]?.switchCode).toBe("SW-025");
    expect([...first.page, ...second.page].some((row) => row.switchCode === "SW-FOREIGN")).toBe(false);
  });
});
