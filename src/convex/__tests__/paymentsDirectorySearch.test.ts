// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("Collections client search", () => {
  it("paginates matching client payment history directly", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Payment page search", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Paged payment client", address: "Address", code: "CL-000777",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 5_000, status: "open", createdAt: 1, updatedAt: 1,
      });
      for (let index = 0; index < 75; index += 1) {
        await ctx.db.insert("payments", {
          tenantId, billId, clientId, amount: 10, currency: "USD", method: "cash",
          status: index % 2 ? "pending" : "approved", collectedBy: adminId, createdAt: index + 1,
        });
      }
      return { adminId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const first = await admin.query(api.payments.listWithBillPage, {
      search: "CL-000777", paginationOpts: { numItems: 25, cursor: null },
    });
    const second = await admin.query(api.payments.listWithBillPage, {
      search: "CL-000777", paginationOpts: { numItems: 25, cursor: first.continueCursor },
    });
    expect(first.page).toHaveLength(25);
    expect(second.page).toHaveLength(25);
    expect(first.isDone).toBe(false);
    expect(new Set([...first.page, ...second.page].map((payment) => payment._id)).size).toBe(50);
  });

  it("returns only same-tenant collector and tenant-admin filter options", async () => {
    const t = convexTest(schema, modules);
    const { adminId, fieldId, collectorId, tenantAdminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Collector options", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign collector options", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Tenant admin" });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId, name: "Local collector" });
      const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId, name: "Field operator" });
      await ctx.db.insert("users", { role: "platform_admin", tenantId, name: "Platform admin in workspace" });
      await ctx.db.insert("users", { role: "collector", tenantId: foreignTenantId, name: "Foreign collector" });
      return { adminId, fieldId, collectorId, tenantAdminId: adminId };
    });
    const options = await t.withIdentity({ subject: adminId }).query(api.payments.collectorOptions, {});
    expect(options.map((option) => option.value).sort()).toEqual([collectorId, tenantAdminId].sort());
    await expect(t.withIdentity({ subject: fieldId }).query(api.payments.collectorOptions, {}))
      .rejects.toThrow(/Forbidden/);
  });

  it("finds tenant payments by client code and phone without traversing earlier payments", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetPaymentId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Payment search", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign payment search", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      for (let index = 0; index < 60; index += 1) {
        const clientId = await ctx.db.insert("clients", {
          tenantId, name: `Client ${index}`, address: "Address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status: "active", balanceDue: 0, createdAt: index,
        });
        const billId = await ctx.db.insert("bills", {
          tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
          total: 500, status: "open", createdAt: index, updatedAt: index,
        });
        await ctx.db.insert("payments", {
          tenantId, billId, clientId, amount: 100, currency: "USD",
          method: "cash", status: "pending", collectedBy: adminId, createdAt: index,
        });
      }
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Target customer", address: "Address", code: "CL-000101",
        phone: "+96131234567", status: "active", balanceDue: 0, createdAt: 61,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 875, status: "open", createdAt: 61, updatedAt: 61,
      });
      const targetPaymentId = await ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 125, currency: "USD",
        method: "cash", status: "pending", collectedBy: adminId, createdAt: 61,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Target customer", address: "Other",
        code: "CL-000101", phone: "+96131234567", status: "active", balanceDue: 0, createdAt: 62,
      });
      const foreignBillId = await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 10,
        currency: "USD", lines: [], total: 9_999, status: "open", createdAt: 62, updatedAt: 62,
      });
      await ctx.db.insert("payments", {
        tenantId: foreignTenantId, billId: foreignBillId, clientId: foreignClientId,
        amount: 500, currency: "USD", method: "cash", status: "pending", collectedBy: adminId, createdAt: 62,
      });
      return { adminId, targetPaymentId };
    });

    const admin = t.withIdentity({ subject: adminId });
    for (const search of ["CL-000101", "+96131234567", "Target customer"]) {
      const result = await admin.query(api.payments.listWithBillPage, {
        search,
        paginationOpts: { numItems: 50, cursor: null },
      });
      expect(result.page.map((payment) => payment._id)).toEqual([targetPaymentId]);
      expect(result.isDone).toBe(true);
    }
  });

  it("finds collection history by a tenant-scoped client name", async () => {
    const t = convexTest(schema, modules);
    const { adminId, paymentId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Collection name search", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Maya", family: "Haddad", address: "Address", code: "CL-200001",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 500, status: "open", createdAt: 1, updatedAt: 1,
      });
      const paymentId = await ctx.db.insert("payments", {
        tenantId, billId, clientId, amount: 100, currency: "USD", method: "cash",
        status: "pending", collectedBy: adminId, createdAt: 1,
      });
      return { adminId, paymentId };
    });
    const result = await t.withIdentity({ subject: adminId }).query(api.payments.listWithBillPage, {
      search: "Maya Haddad", paginationOpts: { numItems: 50, cursor: null },
    });
    expect(result.page.map((payment) => payment._id)).toEqual([paymentId]);
  });
});
