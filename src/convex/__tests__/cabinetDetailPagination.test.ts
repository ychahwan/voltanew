// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("cabinet detail pagination", () => {
  it("pages cabinet assets and latest readings without crossing tenant boundaries", async () => {
    const t = convexTest(schema, modules);
    const { adminId, collectorId, cabinetId, tvCabinetId, foreignAdminId, foreignCabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Cabinet page tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Other cabinet tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const foreignAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Cabinet client", address: "Site", code: "CL-CABINET",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "Electric cabinet", code: "EL-CABINET",
        location: "Site", status: "operational",
      });
      const tvCabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "TV cabinet", code: "TV-CABINET",
        location: "Site", status: "operational",
      });
      for (let index = 0; index < 65; index += 1) {
        const code = String(index).padStart(3, "0");
        await ctx.db.insert("tvCables", {
          tenantId, cabinetId: tvCabinetId, clientId, code: `TV-${code}`, status: "active",
        });
        const switchId = await ctx.db.insert("switches", {
          tenantId, cabinetId, clientId, code: `SW-${code}`, cableCode: `CB-${code}`,
          type: "10A", billingMode: "consumption", status: "active",
        });
        await ctx.db.insert("readings", {
          tenantId, switchId, clientId, year: 2026, month: 1, prevValue: 0,
          currValue: index + 10, kwh: index + 10, recordedBy: adminId, createdAt: index,
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign client", address: "Other", code: "CL-FOREIGN",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId, kind: "tv", name: "Foreign cabinet", code: "TV-FOREIGN",
        location: "Other", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId: foreignTenantId, cabinetId: foreignCabinetId, clientId: foreignClientId,
        code: "TV-FOREIGN", status: "active",
      });
      return { adminId, collectorId, cabinetId, tvCabinetId, foreignAdminId, foreignCabinetId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const header = await asAdmin.query(api.cabinets.detailHeader, { id: cabinetId });
    expect(header?.cabinet._id).toBe(cabinetId);
    expect(await asAdmin.query(api.cabinets.detailHeader, { id: "malformed" })).toBeNull();
    const paginationOpts = { numItems: 500, cursor: null };
    const switchFirst = await asAdmin.query(api.cabinets.switchesPage, { cabinetId, paginationOpts });
    const cableFirst = await asAdmin.query(api.cabinets.cablesPage, { cabinetId: tvCabinetId, paginationOpts });
    expect(switchFirst.page).toHaveLength(50);
    expect(cableFirst.page).toHaveLength(50);
    expect(switchFirst.page[0]?.latestReading).not.toBeNull();
    expect(switchFirst.page.every((row) => row.clientName === "Cabinet client")).toBe(true);
    expect(cableFirst.page.every((row) => row.clientName === "Cabinet client")).toBe(true);
    const switchSecond = await asAdmin.query(api.cabinets.switchesPage, {
      cabinetId,
      paginationOpts: { numItems: 50, cursor: switchFirst.continueCursor },
    });
    const cableSecond = await asAdmin.query(api.cabinets.cablesPage, {
      cabinetId: tvCabinetId,
      paginationOpts: { numItems: 50, cursor: cableFirst.continueCursor },
    });
    expect(switchSecond.page).toHaveLength(15);
    expect(cableSecond.page).toHaveLength(15);
    expect(switchSecond.isDone).toBe(true);
    expect(cableSecond.isDone).toBe(true);
    const emptyUploads = await asAdmin.query(api.cabinets.uploadsPage, {
      cabinetId,
      paginationOpts: { numItems: 500, cursor: null },
    });
    expect(emptyUploads.page).toEqual([]);
    expect(emptyUploads.isDone).toBe(true);

    const foreignResults = await t.withIdentity({ subject: foreignAdminId }).query(api.cabinets.cablesPage, {
      cabinetId: tvCabinetId,
      paginationOpts,
    });
    expect(foreignResults.page).toEqual([]);
    expect(await t.withIdentity({ subject: foreignAdminId }).query(api.cabinets.detailHeader, { id: cabinetId })).toBeNull();
    expect(await t.withIdentity({ subject: adminId }).query(api.cabinets.detailHeader, { id: foreignCabinetId })).toBeNull();
    await expect(t.withIdentity({ subject: collectorId }).query(api.cabinets.switchesPage, {
      cabinetId,
      paginationOpts,
    })).rejects.toThrow(/Forbidden/);
  });

  it("fails closed when the compatibility detail endpoint exceeds its asset ceiling", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Dense cabinet tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Dense client", address: "Site", code: "CL-DENSE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "Dense cabinet", code: "TV-DENSE",
        location: "Site", status: "operational",
      });
      for (let index = 0; index < 501; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId, cabinetId, clientId, code: `TV-${String(index).padStart(4, "0")}`, status: "active",
        });
      }
      return { adminId, cabinetId };
    });
    await expect(t.withIdentity({ subject: adminId }).query(api.cabinets.detail, { id: cabinetId }))
      .rejects.toThrow(/too many attached assets/i);
  });

  it("fails closed on a same-tenant asset that references a foreign client", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Local reference tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign reference tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign client", address: "Other", code: "CL-FOREIGN-REF",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "Local cabinet", code: "TV-LOCAL-REF",
        location: "Site", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId, clientId: foreignClientId, code: "TV-BAD-REF", status: "active",
      });
      return { adminId, cabinetId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.cabinets.cablesPage, {
      cabinetId,
      paginationOpts: { numItems: 50, cursor: null },
    })).rejects.toThrow(/outside this tenant/i);
    await expect(asAdmin.query(api.cabinets.detail, { id: cabinetId }))
      .rejects.toThrow(/outside this tenant/i);
  });
});
