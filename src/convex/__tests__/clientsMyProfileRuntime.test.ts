// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("customer profile scale and reference safety", () => {
  it("selects the same-tenant portal link even when a foreign legacy link sorts first", async () => {
    const t = convexTest(schema, modules);
    const { userId, localClientId, localBillId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Local customer tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign customer tenant", createdAt: 2 });
      const userId = await ctx.db.insert("users", { role: "customer", tenantId });
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId, userId, name: "Foreign legacy link", address: "Other",
        code: "CL-FOREIGN-LINK", status: "active", balanceDue: 0, createdAt: 1,
      });
      const localClientId = await ctx.db.insert("clients", {
        tenantId, userId, name: "Local portal client", address: "Local",
        code: "CL-LOCAL-LINK", status: "active", balanceDue: 0, createdAt: 2,
      });
      const localBillId = await ctx.db.insert("bills", {
        tenantId, clientId: localClientId, year: 2026, month: 10, currency: "USD",
        lines: [], total: 1_000, status: "open", createdAt: 3, updatedAt: 3,
      });
      await ctx.db.insert("payments", {
        tenantId, clientId: localClientId, billId: localBillId, amount: 100,
        currency: "USD", method: "cash", status: "pending", collectedBy: userId,
        createdAt: 4,
      });
      return { userId, localClientId, localBillId };
    });

    const asCustomer = t.withIdentity({ subject: userId });
    await expect(asCustomer.query(api.clients.list, {})).resolves.toMatchObject([
      { _id: localClientId, name: "Local portal client" },
    ]);
    await expect(asCustomer.query(api.clients.myProfile, {})).resolves.toMatchObject({
      client: { _id: localClientId, name: "Local portal client" },
    });
    await expect(asCustomer.query(api.bills.list, {
      year: 2026, month: 10, paginationOpts: { numItems: 25, cursor: null },
    })).resolves.toMatchObject({ page: [{ _id: localBillId }] });
    await expect(asCustomer.query(api.payments.list, {})).resolves.toMatchObject([
      { billId: localBillId, clientId: localClientId },
    ]);
    await expect(asCustomer.query(api.payments.listWithBill, {})).resolves.toMatchObject([
      {
        billId: localBillId,
        clientId: localClientId,
        billYear: 2026,
        billMonth: 10,
      },
    ]);
    await expect(asCustomer.query(api.payments.listWithBillPage, {
      paginationOpts: { numItems: 25, cursor: null },
    })).resolves.toMatchObject({ page: [{ billId: localBillId, clientId: localClientId }] });
  });

  it("fails closed when legacy data has multiple portal links in the same tenant", async () => {
    const t = convexTest(schema, modules);
    const userId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Duplicate customer tenant", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "customer", tenantId });
      for (const suffix of ["A", "B"]) {
        await ctx.db.insert("clients", {
          tenantId, userId, name: `Portal client ${suffix}`, address: "Local",
          code: `CL-DUP-${suffix}`, status: "active", balanceDue: 0, createdAt: suffix === "A" ? 1 : 2,
        });
      }
      return userId;
    });

    const asCustomer = t.withIdentity({ subject: userId });
    await expect(asCustomer.query(api.clients.list, {})).resolves.toEqual([]);
    await expect(asCustomer.query(api.clients.myProfile, {})).resolves.toBeNull();
  });

  it("derives customer service state from linked assets without scanning tenant cabinets", async () => {
    const t = convexTest(schema, modules);
    const { userId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Customer profile tenant", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "customer", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, userId, name: "Profile client", address: "Site", code: "CL-PROFILE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      await ctx.db.insert("settings", {
        tenantId, currency: "USD", defaultCablePrice: 0,
        stationStatus: "operational",
      });
      const serviceCabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "Service cabinet", code: "TV-SVC",
        location: "Site", status: "maintenance",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId: serviceCabinetId, clientId,
        code: "TV-PROFILE", status: "active",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId: serviceCabinetId, clientId,
        code: "TV-ARCHIVED-PROFILE", status: "archived",
      });
      for (let index = 0; index < 1_200; index += 1) {
        await ctx.db.insert("cabinets", {
          tenantId, kind: index % 2 === 0 ? "tv" : "electricity",
          name: `Unrelated cabinet ${index}`, code: `CAB-${String(index).padStart(4, "0")}`,
          location: "Other", status: "operational",
        });
      }
      return { userId, clientId };
    });

    const profile = await t.withIdentity({ subject: userId }).query(api.clients.myProfile, {});
    expect(profile).toMatchObject({
      client: { _id: clientId },
      tvCableCount: 2,
      switchCount: 0,
      services: { cable: true, electricity: false },
      serviceStatus: { cable: "maintenance", electricity: "down" },
      networkStatus: "maintenance",
    });
  });

  it("returns an explicit unavailable profile when service rows exceed its safe bound", async () => {
    const t = convexTest(schema, modules);
    const { userId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large customer profile tenant", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "customer", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, userId, name: "Large profile client", address: "Site", code: "CL-LARGE-PROFILE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "Large service cabinet", code: "TV-LARGE",
        location: "Site", status: "operational",
      });
      for (let index = 0; index < 251; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId, cabinetId, clientId, code: `TV-${String(index).padStart(3, "0")}`,
          status: "active",
        });
      }
      return { userId, clientId };
    });
    await expect(t.withIdentity({ subject: userId }).query(api.clients.myProfile, {}))
      .resolves.toEqual({ unavailable: true, client: expect.objectContaining({ _id: clientId }) });
  });

  it("withholds profile network status for a corrupt cross-tenant cabinet reference", async () => {
    const t = convexTest(schema, modules);
    const { userId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Local profile tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign profile tenant", createdAt: 2 });
      const userId = await ctx.db.insert("users", { role: "customer", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, userId, name: "Corrupt profile client", address: "Site", code: "CL-CORRUPT-PROFILE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId, kind: "tv", name: "Foreign cabinet", code: "TV-FOREIGN-PROFILE",
        location: "Other", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId: foreignCabinetId, clientId, code: "TV-CORRUPT-PROFILE", status: "active",
      });
      return { userId, clientId };
    });
    await expect(t.withIdentity({ subject: userId }).query(api.clients.myProfile, {}))
      .resolves.toEqual({ unavailable: true, client: expect.objectContaining({ _id: clientId }) });
  });
});
