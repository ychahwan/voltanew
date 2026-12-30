// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("staff readings period pagination", () => {
  it("bounds pages, enriches rows with tenant-owned labels, and searches switch codes", async () => {
    const t = convexTest(schema, modules);
    const { adminId, customerId, clientId, foreignClientId, switchIds } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Readings tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Local client",
        address: "Test",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      await ctx.db.patch(clientId, { userId: customerId });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Local cabinet",
        code: "EL-1",
        location: "Test",
        status: "operational",
      });
      const switchIds: Id<"switches">[] = [];
      for (let index = 0; index < 115; index += 1) {
        const switchId = await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: `RD-${String(index).padStart(3, "0")}`,
          cableCode: `EL-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
        switchIds.push(switchId);
        await ctx.db.insert("readings", {
          tenantId,
          switchId,
          clientId,
          year: 2026,
          month: 10,
          prevValue: 100,
          currValue: 120,
          kwh: 20,
          recordedBy: adminId,
          createdAt: index,
        });
      }
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: `RD-000A${String(index).padStart(2, "0")}`,
          cableCode: `EL-S-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "suspended",
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Other",
        code: "CL-X",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "electricity",
        name: "Foreign cabinet",
        code: "EL-X",
        location: "Other",
        status: "operational",
      });
      const foreignSwitchId = await ctx.db.insert("switches", {
        tenantId: foreignTenantId,
        cabinetId: foreignCabinetId,
        clientId: foreignClientId,
        code: "RD-FOREIGN",
        cableCode: "EL-X",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("readings", {
        tenantId: foreignTenantId,
        switchId: foreignSwitchId,
        clientId: foreignClientId,
        year: 2026,
        month: 10,
        prevValue: 100,
        currValue: 120,
        kwh: 20,
        recordedBy: adminId,
        createdAt: 100,
      });
      return { adminId, customerId, clientId, foreignClientId, switchIds };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.readings.directoryCountByPeriod, {
      year: 2026,
      month: 10,
    })).resolves.toEqual({ totalRecordCount: 115 });
    await expect(t.withIdentity({ subject: customerId }).query(api.readings.directoryCountByPeriod, {
      year: 2026,
      month: 10,
    })).resolves.toBeNull();
    const first = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(first.page).toHaveLength(100);
    expect(first.isDone).toBe(false);
    expect(first.page.every((row) => row.clientName === "Local client")).toBe(true);
    expect(first.page.some((row) => row.switchCode === "RD-FOREIGN")).toBe(false);

    const second = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(15);
    expect(second.isDone).toBe(true);
    expect(new Set([...first.page, ...second.page].map((row) => row._id)).size).toBe(115);
    const searched = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      search: "rd-064",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(searched.page.map((row) => row.switchCode)).toEqual(["RD-064"]);
    const searchedByClient = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      search: "Local client",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(searchedByClient.page).toHaveLength(25);
    expect(searchedByClient.isDone).toBe(false);
    const crossTenantSearch = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      search: "Foreign",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(crossTenantSearch.page).toEqual([]);
    const sorted = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      sortBy: "switch",
      sortDirection: "asc",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(sorted.page.map((row) => row.switchCode)).toEqual(
      Array.from({ length: 25 }, (_, index) => `RD-${String(index).padStart(3, "0")}`),
    );
    const sortedNext = await asAdmin.query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      sortBy: "switch",
      sortDirection: "asc",
      paginationOpts: { numItems: 25, cursor: sorted.continueCursor },
    });
    expect(sortedNext.page[0]?.switchCode).toBe("RD-025");
    const switchHistory = await asAdmin.query(api.readings.forSwitchPage, {
      switchId: switchIds[0]!,
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(switchHistory.page).toHaveLength(1);
    expect(switchHistory.page[0]?.switchId).toBe(switchIds[0]);

    const matches = await asAdmin.query(api.readings.searchActiveConsumptionSwitches, { q: "rd-0" });
    expect(matches).toHaveLength(20);
    expect(matches.every((row) => row.code.startsWith("RD-0"))).toBe(true);
    expect(matches.every((row) => row.clientName === "Local client")).toBe(true);
    expect(switchIds).toHaveLength(115);
    const asCustomer = t.withIdentity({ subject: customerId });
    const recent = await asCustomer.query(api.readings.recentConsumption, { clientId });
    expect(recent).toEqual({
      status: "available",
      periods: [{ key: "2026-10", label: "10/26", kwh: 2_300 }],
    });
    const foreignRecent = await asCustomer.query(api.readings.recentConsumption, { clientId: foreignClientId });
    expect(foreignRecent).toEqual({ status: "unavailable", periods: [] });
  });

  it("does not expose period rows to customer accounts", async () => {
    const t = convexTest(schema, modules);
    const { customerId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Customer tenant", createdAt: 1 });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      return { customerId };
    });
    const page = await t.withIdentity({ subject: customerId }).query(api.readings.listByPeriodPage, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(page.page).toEqual([]);
    expect(page.isDone).toBe(true);
  });

  it("searches matching indexed switches and clients when the period has over 1,000 readings", async () => {
    const t = convexTest(schema, modules);
    const { adminId, switchId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large readings tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Large readings cabinet",
        code: "EL-LARGE",
        location: "Test",
        status: "operational",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Bulk client",
        address: "Test",
        code: "CL-BULK",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      for (let index = 0; index < 1_001; index += 1) {
        const id = await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: `RD-${String(index).padStart(4, "0")}`,
          cableCode: `EL-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
        await ctx.db.insert("readings", {
          tenantId,
          switchId: id,
          clientId,
          year: 2026,
          month: 10,
          prevValue: 100,
          currValue: 120,
          kwh: 20,
          recordedBy: adminId,
          createdAt: index,
        });
      }
      const targetClientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Search target",
        address: "Test",
        code: "CL-TARGET",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId: targetClientId,
        code: "TARGET-READING",
        cableCode: "EL-TARGET",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("readings", {
        tenantId,
        switchId,
        clientId: targetClientId,
        year: 2026,
        month: 10,
        prevValue: 100,
        currValue: 120,
        kwh: 20,
        recordedBy: adminId,
        createdAt: 2,
      });
      return { adminId, switchId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const pageArgs = { year: 2026, month: 10, paginationOpts: { numItems: 25, cursor: null } };
    await expect(asAdmin.query(api.readings.listByPeriodPage, {
      ...pageArgs,
      search: "TARGET-READING",
    })).resolves.toMatchObject({
      page: [{ switchId, switchCode: "TARGET-READING", clientName: "Search target" }],
      isDone: true,
    });
    await expect(asAdmin.query(api.readings.listByPeriodPage, {
      ...pageArgs,
      search: "Search target",
    })).resolves.toMatchObject({
      page: [{ switchId, switchCode: "TARGET-READING", clientName: "Search target" }],
      isDone: true,
    });
  }, 30_000);
});
