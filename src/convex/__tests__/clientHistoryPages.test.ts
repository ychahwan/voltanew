// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("client detail history pagination", () => {
  it("pages same-tenant readings and payments without materializing client history", async () => {
    const t = convexTest(schema, modules);
    const { adminId, customerId, collectorId, clientId, foreignClientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "History tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, userId: customerId, name: "History client", address: "Local", code: "CL-HIST",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign client", address: "Other", code: "CL-FOREIGN",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "History cabinet", code: "EL-HIST",
        location: "Local", status: "operational",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId, clientId, cabinetId, code: "SW-HIST", cableCode: "CB-1", type: "10A",
        billingMode: "consumption", status: "active",
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 100_000,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      for (let index = 0; index < 1_205; index += 1) {
        const month = (index % 12) + 1;
        const year = 2020 + Math.floor(index / 12);
        await ctx.db.insert("readings", {
          tenantId, clientId, switchId, year, month, prevValue: index, currValue: index + 1,
          kwh: 1, recordedBy: adminId, createdAt: index,
        });
        await ctx.db.insert("payments", {
          tenantId, billId, clientId, amount: 100, currency: "USD", method: "cash",
          status: index % 2 === 0 ? "approved" : "pending", collectedBy: collectorId, createdAt: index,
        });
      }
      return { adminId, customerId, collectorId, clientId, foreignClientId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const firstReadings = await asAdmin.query(api.clients.readingsPage, {
      clientId, paginationOpts: { numItems: 500, cursor: null },
    });
    expect(firstReadings.page).toHaveLength(25);
    expect(firstReadings.page[0]).toMatchObject({ switchCode: "SW-HIST", currValue: 1_205 });
    expect(firstReadings.isDone).toBe(false);
    const secondReadings = await asAdmin.query(api.clients.readingsPage, {
      clientId, paginationOpts: { numItems: 25, cursor: firstReadings.continueCursor },
    });
    expect(secondReadings.page).toHaveLength(25);

    const firstPayments = await asAdmin.query(api.clients.paymentHistoryPage, {
      clientId, paginationOpts: { numItems: 500, cursor: null },
    });
    expect(firstPayments.page).toHaveLength(25);
    expect(firstPayments.page[0]?.createdAt).toBe(1_204);
    expect(firstPayments.isDone).toBe(false);
    const secondPayments = await asAdmin.query(api.clients.paymentHistoryPage, {
      clientId, paginationOpts: { numItems: 25, cursor: firstPayments.continueCursor },
    });
    expect(secondPayments.page).toHaveLength(25);

    const asCustomer = t.withIdentity({ subject: customerId });
    expect((await asCustomer.query(api.clients.readingsPage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).page).toHaveLength(25);
    expect(await asCustomer.query(api.clients.paymentHistoryPage, {
      clientId: foreignClientId, paginationOpts: { numItems: 25, cursor: null },
    })).toMatchObject({ page: [], isDone: true });

    await expect(t.withIdentity({ subject: collectorId }).query(api.clients.paymentHistoryPage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/Forbidden/);
  });

  it("rejects a page containing a corrupt foreign-tenant reading instead of leaking it", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Local", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Local", code: "CL-1", status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId, kind: "electricity", name: "Foreign", code: "EL-F",
        location: "Other", status: "operational",
      });
      const foreignSwitchId = await ctx.db.insert("switches", {
        tenantId: foreignTenantId, clientId, cabinetId: foreignCabinetId, code: "SW-F",
        cableCode: "CB-F", type: "10A", billingMode: "consumption", status: "active",
      });
      await ctx.db.insert("readings", {
        tenantId: foreignTenantId, clientId, switchId: foreignSwitchId, year: 2026, month: 10,
        prevValue: 0, currValue: 1, kwh: 1, recordedBy: adminId, createdAt: 1,
      });
      return { adminId, clientId };
    });

    await expect(t.withIdentity({ subject: adminId }).query(api.clients.readingsPage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/inconsistent tenant or client link/);
  });
});
