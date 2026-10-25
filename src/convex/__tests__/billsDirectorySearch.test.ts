// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("Bills directory client search", () => {
  it("paginates one client's bills directly after exact identifier lookup", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Bill page search", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Paged client", address: "Address", code: "CL-000777",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      for (let index = 0; index < 30; index += 1) {
        await ctx.db.insert("bills", {
          tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
          total: 100, status: "open", createdAt: index + 1, updatedAt: index + 1,
        });
      }
      return { adminId, clientId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const first = await admin.query(api.bills.list, {
      year: 2026, month: 10, search: "CL-000777",
      paginationOpts: { numItems: 10, cursor: null },
    });
    const second = await admin.query(api.bills.list, {
      year: 2026, month: 10, search: "CL-000777",
      paginationOpts: { numItems: 10, cursor: first.continueCursor },
    });
    expect(first.page).toHaveLength(10);
    expect(second.page).toHaveLength(10);
    expect(new Set([...first.page, ...second.page].map((bill) => bill.clientId))).toEqual(new Set([clientId]));
    expect(first.isDone).toBe(false);
  });

  it("finds bills by client code or phone without traversing earlier bills", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetBillId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Bill search", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign bill search", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      for (let index = 0; index < 40; index += 1) {
        const clientId = await ctx.db.insert("clients", {
          tenantId, name: `Client ${index}`, address: "Address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status: "active", balanceDue: 0, createdAt: index,
        });
        await ctx.db.insert("bills", {
          tenantId, clientId, year: 2026, month: 10, currency: "USD",
          lines: [], total: 500, status: "open", createdAt: index, updatedAt: index,
        });
      }
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Target customer", address: "Address", code: "CL-000101",
        phone: "+96131234567", status: "active", balanceDue: 0, createdAt: 41,
      });
      const targetBillId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD",
        lines: [], total: 875, status: "open", createdAt: 41, updatedAt: 41,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Target customer", address: "Other",
        code: "CL-000101", phone: "+96131234567", status: "active", balanceDue: 0, createdAt: 42,
      });
      await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 10,
        currency: "USD", lines: [], total: 9_999, status: "open", createdAt: 42, updatedAt: 42,
      });
      return { adminId, targetBillId };
    });

    const admin = t.withIdentity({ subject: adminId });
    for (const search of ["CL-000101", "+96131234567", "Target customer"]) {
      const result = await admin.query(api.bills.list, {
        year: 2026, month: 10, search,
        paginationOpts: { numItems: 25, cursor: null },
      });
      expect(result.page.map((bill) => bill._id)).toEqual([targetBillId]);
      expect(result.isDone).toBe(true);
    }
  });

  it("resolves a first and family name without exposing duplicate names from another tenant", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetBillId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Name search", createdAt: 1 });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Other name search", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Rima", family: "Khoury", address: "Address", code: "CL-100001",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const targetBillId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
        total: 200, status: "open", createdAt: 1, updatedAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: otherTenantId, name: "Rima", family: "Khoury", address: "Other",
        code: "CL-100001", status: "active", balanceDue: 0, createdAt: 2,
      });
      await ctx.db.insert("bills", {
        tenantId: otherTenantId, clientId: foreignClientId, year: 2026, month: 10,
        currency: "USD", lines: [], total: 999, status: "open", createdAt: 2, updatedAt: 2,
      });
      return { adminId, targetBillId };
    });
    const result = await t.withIdentity({ subject: adminId }).query(api.bills.list, {
      year: 2026, month: 10, search: "Rima Khoury",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(result.page.map((bill) => bill._id)).toEqual([targetBillId]);
  });

  it("fails closed when a client name is ambiguous within the tenant", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Ambiguous name search", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      for (const [family, suffix] of [["Khalil", "1"], ["Haddad", "2"]]) {
        const clientId = await ctx.db.insert("clients", {
          tenantId, name: "Dora", family, address: "Address", code: `CL-30000${suffix}`,
          status: "active", balanceDue: 0, createdAt: Number(suffix),
        });
        await ctx.db.insert("bills", {
          tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [],
          total: 100, status: "open", createdAt: Number(suffix), updatedAt: Number(suffix),
        });
      }
      return { adminId };
    });
    const result = await t.withIdentity({ subject: adminId }).query(api.bills.list, {
      year: 2026, month: 10, search: "Dora",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(result.page).toEqual([]);
    expect(result.isDone).toBe(true);
  });
});
