// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("payment review read authorization through public Convex endpoints", () => {
  it("keeps the paginated review feed admin-only except for a collector's own rows", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Payment page scope", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign payment page scope", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      const officeId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId, name: "Collector" });
      const otherCollectorId = await ctx.db.insert("users", { role: "collector", tenantId, name: "Other collector" });
      const foreignAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Payment client", address: "A", code: "CL-PAGE",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign client", address: "B", code: "CL-FOREIGN",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 100, status: "open", createdAt: 1, updatedAt: 1,
      });
      const foreignBillId = await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 10,
        currency: "USD", lines: [], total: 100, status: "open", createdAt: 2, updatedAt: 2,
      });
      const ownPaymentId = await ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 25, currency: "USD", method: "cash",
        status: "pending", collectedBy: collectorId, createdAt: 1,
      });
      const otherPaymentId = await ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 25, currency: "USD", method: "cash",
        status: "pending", collectedBy: otherCollectorId, createdAt: 2,
      });
      const foreignPaymentId = await ctx.db.insert("payments", {
        tenantId: foreignTenantId, billId: foreignBillId, clientId: foreignClientId,
        amount: 25, currency: "USD", method: "cash", status: "pending",
        collectedBy: foreignAdminId, createdAt: 3,
      });
      return {
        adminId, officeId, fieldId, collectorId, otherCollectorId, foreignAdminId,
        ownPaymentId, otherPaymentId, foreignPaymentId,
      };
    });
    const pageArgs = { paginationOpts: { numItems: 25, cursor: null } };

    await expect(t.query(api.payments.listWithBillPage, pageArgs)).rejects.toThrow(/Not authenticated/);
    for (const userId of [ids.officeId, ids.fieldId]) {
      await expect(t.withIdentity({ subject: userId }).query(api.payments.listWithBillPage, pageArgs))
        .rejects.toThrow(/Forbidden/);
    }

    const collector = t.withIdentity({ subject: ids.collectorId });
    const ownPage = await collector.query(api.payments.listWithBillPage, pageArgs);
    expect(ownPage.page.map(({ _id }) => _id)).toEqual([ids.ownPaymentId]);
    await expect(collector.query(api.payments.listWithBillPage, {
      ...pageArgs,
      collectorId: ids.otherCollectorId,
    })).rejects.toThrow(/Forbidden/);

    const admin = t.withIdentity({ subject: ids.adminId });
    const adminPage = await admin.query(api.payments.listWithBillPage, pageArgs);
    expect(new Set(adminPage.page.map(({ _id }) => _id))).toEqual(
      new Set([ids.ownPaymentId, ids.otherPaymentId]),
    );
    expect(adminPage.page.map(({ _id }) => _id)).not.toContain(ids.foreignPaymentId);
    await expect(admin.query(api.payments.listWithBillPage, {
      ...pageArgs,
      collectorId: ids.foreignAdminId,
    })).rejects.toThrow(/not available in this tenant/);
  });

  it("restricts pending bill rows and collector options to the active tenant and admin roles", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA, name: "Admin A" });
      const officeA = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
      const collectorA = await ctx.db.insert("users", { role: "collector", tenantId: tenantA, name: "Collector A" });
      const collectorB = await ctx.db.insert("users", { role: "collector", tenantId: tenantB, name: "Collector B" });
      const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB, name: "Admin B" });
      const platformA = await ctx.db.insert("users", { role: "platform_admin", tenantId: tenantA, name: "Platform A" });
      const clientA = await ctx.db.insert("clients", {
        tenantId: tenantA, name: "Client A", address: "A", code: "CL-A", status: "active", balanceDue: 0, createdAt: 1,
      });
      const clientB = await ctx.db.insert("clients", {
        tenantId: tenantB, name: "Client B", address: "B", code: "CL-B", status: "active", balanceDue: 0, createdAt: 2,
      });
      const billA = await ctx.db.insert("bills", {
        tenantId: tenantA, clientId: clientA, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      const billB = await ctx.db.insert("bills", {
        tenantId: tenantB, clientId: clientB, year: 2026, month: 10, currency: "USD", lines: [], total: 100,
        status: "open", createdAt: 2, updatedAt: 2,
      });
      const paymentA = await ctx.db.insert("payments", {
        tenantId: tenantA, billId: billA, clientId: clientA, amount: 25, currency: "USD", method: "cash",
        status: "pending", collectedBy: collectorA, createdAt: 3,
      });
      const paymentB = await ctx.db.insert("payments", {
        tenantId: tenantB, billId: billB, clientId: clientB, amount: 50, currency: "USD", method: "cash",
        status: "pending", collectedBy: collectorB, createdAt: 4,
      });
      return { tenantA, adminA, officeA, collectorA, collectorB, adminB, platformA, billA, billB, paymentA, paymentB };
    });

    const admin = t.withIdentity({ subject: ids.adminA });
    const pending = await admin.query(api.payments.pendingForBill, { billId: ids.billA });
    expect(pending).toEqual({
      available: true,
      payments: [{ _id: ids.paymentA, amount: 25, currency: "USD" }],
    });
    await expect(admin.query(api.payments.pendingForBill, { billId: ids.billB })).resolves.toEqual({
      available: true,
      payments: [],
    });

    const options = await admin.query(api.payments.collectorOptions, {});
    expect(options.map(({ value }) => value).sort()).toEqual([ids.adminA, ids.collectorA].sort());
    expect(options.map(({ value }) => value)).not.toContain(ids.collectorB);
    expect(options.map(({ value }) => value)).not.toContain(ids.adminB);
    expect(options.map(({ value }) => value)).not.toContain(ids.platformA);

    await expect(t.query(api.payments.pendingForBill, { billId: ids.billA })).rejects.toThrow(/Not authenticated/);
    await expect(t.withIdentity({ subject: ids.officeA }).query(api.payments.pendingForBill, { billId: ids.billA }))
      .rejects.toThrow(/Forbidden/);
    await expect(t.withIdentity({ subject: ids.collectorA }).query(api.payments.pendingForBill, { billId: ids.billA }))
      .rejects.toThrow(/Forbidden/);
    await expect(t.withIdentity({ subject: ids.officeA }).query(api.payments.collectorOptions, {}))
      .rejects.toThrow(/Forbidden/);
    await expect(t.withIdentity({ subject: ids.collectorA }).query(api.payments.collectorOptions, {}))
      .rejects.toThrow(/Forbidden/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(ids.paymentA)).toMatchObject({ status: "pending", tenantId: ids.tenantA });
      expect(await ctx.db.get(ids.paymentB)).toMatchObject({ status: "pending" });
    });
  });
});
