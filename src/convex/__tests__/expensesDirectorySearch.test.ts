// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("expense description directory search", () => {
  it("applies year, month, and currency constraints before pagination and search results", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Expense filtered directory", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign filtered directory", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      const categoryId = await ctx.db.insert("expenseCategories", {
        tenantId, name: "Operations", icon: "Tag", color: "slate", isTemplate: false, status: "active",
      });
      const foreignCategoryId = await ctx.db.insert("expenseCategories", {
        tenantId: foreignTenantId, name: "Operations", icon: "Tag", color: "slate",
        isTemplate: false, status: "active",
      });
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("expenses", {
          tenantId, categoryId, amount: 100, currency: "USD", date: "2026-10-10",
          description: "Routine office supply " + index, recordedBy: adminId, createdAt: index,
        });
      }
      await ctx.db.insert("expenses", {
        tenantId, categoryId, amount: 875, currency: "LBP", date: "2025-10-10",
        description: "Emergency transformer repair", recordedBy: adminId, createdAt: 61,
      });
      const targetId = await ctx.db.insert("expenses", {
        tenantId, categoryId, amount: 875, currency: "LBP", date: "2026-10-11",
        description: "Emergency transformer repair", recordedBy: adminId, createdAt: 62,
      });
      await ctx.db.insert("expenses", {
        tenantId: foreignTenantId, categoryId: foreignCategoryId, amount: 9_999,
        currency: "LBP", date: "2026-10-11", description: "Emergency transformer repair",
        recordedBy: adminId, createdAt: 63,
      });
      return { adminId, targetId };
    });

    const admin = t.withIdentity({ subject: adminId });
    const paginationOpts = { numItems: 10, cursor: null };
    const filteredPage = await admin.query(api.expenses.listPage, {
      year: 2026, month: 10, currency: "LBP", paginationOpts,
    });
    const filteredSearch = await admin.query(api.expenses.listPage, {
      search: "Emergency transformer", year: 2026, month: 10, currency: "LBP", paginationOpts,
    });

    expect(filteredPage.page.map((expense) => expense._id)).toEqual([targetId]);
    expect(filteredPage.isDone).toBe(true);
    expect(filteredSearch.page.map((expense) => expense._id)).toEqual([targetId]);
    expect(filteredSearch.isDone).toBe(true);
    await expect(admin.query(api.expenses.listPage, {
      month: 10, currency: "LBP", paginationOpts,
    })).rejects.toThrow(/Choose a year/);
  });

  it("finds a matching expense after the first page without crossing tenants", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Expense search", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign expense search", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "Admin" });
      const categoryId = await ctx.db.insert("expenseCategories", {
        tenantId, name: "Operations", icon: "Tag", color: "slate", isTemplate: false, status: "active",
      });
      const foreignCategoryId = await ctx.db.insert("expenseCategories", {
        tenantId: foreignTenantId, name: "Operations", icon: "Tag", color: "slate", isTemplate: false, status: "active",
      });
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("expenses", {
          tenantId, categoryId, amount: 100, currency: "USD", date: "2026-10-01",
          description: `Routine fuel receipt ${index}`, recordedBy: adminId, createdAt: index,
        });
      }
      const targetId = await ctx.db.insert("expenses", {
        tenantId, categoryId, amount: 875, currency: "USD", date: "2026-10-02",
        description: "Emergency transformer repair", recordedBy: adminId, createdAt: 61,
      });
      await ctx.db.insert("expenses", {
        tenantId: foreignTenantId, categoryId: foreignCategoryId, amount: 9_999,
        currency: "USD", date: "2026-10-02", description: "Emergency transformer repair",
        recordedBy: adminId, createdAt: 62,
      });
      return { adminId, targetId };
    });

    const result = await t.withIdentity({ subject: adminId }).query(api.expenses.listPage, {
      search: "transformer repair",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(result.page.map((expense) => expense._id)).toEqual([targetId]);
    expect(result.isDone).toBe(true);
  });
});
