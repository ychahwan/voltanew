// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

describe("paginated client bill history", () => {
  it("keeps collector bill search while limiting client-detail bills to manager roles", async () => {
    const t = convexTest(schema, modules);
    const { clientId, collectorId, fieldId, officeId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId });
      const officeId = await ctx.db.insert("users", { role: "office_operator", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-ROLE-CHECK",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 1, currency: "USD", lines: [],
        total: 1_000, status: "open", createdAt: 1, updatedAt: 1,
      });
      return { clientId, collectorId, fieldId, officeId };
    });

    const asCollector = t.withIdentity({ subject: collectorId });
    const asField = t.withIdentity({ subject: fieldId });
    const asOffice = t.withIdentity({ subject: officeId });

    await expect(asCollector.query(api.bills.listForClientWithState, { clientId }))
      .resolves.toMatchObject({ available: true, bills: [{ total: 1_000 }] });
    await expect(asField.query(api.bills.listForClientWithState, { clientId }))
      .rejects.toThrow(/Forbidden/);
    await expect(asCollector.query(api.bills.listForClientWithStatePage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/Forbidden/);
    await expect(asField.query(api.bills.listForClientWithStatePage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/Forbidden/);
    await expect(asOffice.query(api.bills.listForClientWithStatePage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    })).resolves.toMatchObject({ page: [{ total: 1_000 }] });
  });

  it("scopes the mobile collector bill-history query to assigned client zones", async () => {
    const t = convexTest(schema, modules);
    const { collectorId, northClientId, southClientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
      const northClientId = await ctx.db.insert("clients", {
        tenantId, name: "North client", address: "North", code: "CL-NORTH",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const southClientId = await ctx.db.insert("clients", {
        tenantId, name: "South client", address: "South", code: "CL-SOUTH",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      const northCabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "North", code: "CAB-N", location: "North",
        zone: "North", status: "operational",
      });
      const southCabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "South", code: "CAB-S", location: "South",
        zone: "South", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId: northCabinetId, clientId: northClientId, code: "TVC-N",
        status: "active",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId: southCabinetId, clientId: southClientId, code: "TVC-S",
        status: "active",
      });
      await ctx.db.insert("zoneStaffAssignments", {
        tenantId, userId: collectorId, zone: "North", kind: "collector", createdAt: 1,
      });
      for (const clientId of [northClientId, southClientId]) {
        await ctx.db.insert("bills", {
          tenantId, clientId, year: 2026, month: 1, currency: "USD", lines: [],
          total: 1_000, status: "open", createdAt: 1, updatedAt: 1,
        });
      }
      return { collectorId, northClientId, southClientId };
    });

    const asCollector = t.withIdentity({ subject: collectorId });
    await expect(asCollector.query(api.bills.listForClientWithState, { clientId: northClientId }))
      .resolves.toMatchObject({ available: true, bills: [{ total: 1_000 }] });
    await expect(asCollector.query(api.bills.listForClientWithState, { clientId: southClientId }))
      .resolves.toMatchObject({ available: true, bills: [] });
  });

  it("pages through more than 1,000 bills and preserves exact per-bill payment state", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientId, firstBillId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-PAGED-BILLS",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      let firstBillId: Id<"bills"> | undefined;
      for (let index = 0; index < 1_205; index += 1) {
        const billId = await ctx.db.insert("bills", {
          tenantId, clientId, year: 2020 + Math.floor(index / 12), month: (index % 12) + 1,
          currency: "USD", lines: [], total: 1_000, status: index === 0 ? "partial" : index % 10 === 0 ? "void" : "open",
          createdAt: index, updatedAt: index,
        });
        if (index === 0) firstBillId = billId;
      }
      if (!firstBillId) throw new Error("Expected first test bill to be created");
      await ctx.db.insert("payments", {
        tenantId, clientId, billId: firstBillId, amount: 300, currency: "USD", method: "cash",
        status: "approved", collectedBy: adminId, createdAt: 10,
      });
      await ctx.db.insert("payments", {
        tenantId, clientId, billId: firstBillId, amount: 100, currency: "USD", method: "cash",
        status: "pending", collectedBy: adminId, createdAt: 11,
      });
      return { adminId, clientId, firstBillId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.bills.listForClientWithStatePage, {
      clientId, paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(first.page).toHaveLength(25);
    expect(first.page[0]).toMatchObject({
      _id: firstBillId,
      paymentSummaryAvailable: true,
      paidAmount: 300,
      pendingAmount: 100,
      dueAmount: 700,
    });
    expect(first.isDone).toBe(false);

    let cursor = first.continueCursor;
    let rawBillCount = first.page.length;
    let pages = 1;
    let isDone = first.isDone;
    while (!isDone) {
      const next = await asAdmin.query(api.bills.listForClientWithStatePage, {
        clientId, paginationOpts: { numItems: 25, cursor },
      });
      expect(next.page.length).toBeLessThanOrEqual(25);
      rawBillCount += next.page.length;
      pages += 1;
      cursor = next.continueCursor;
      isDone = next.isDone;
    }
    expect(rawBillCount).toBe(1_205);
    expect(pages).toBeGreaterThan(40);
  });

  it("withholds a partial per-bill summary when its payment history exceeds the page budget", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-MANY-PAYMENTS",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const billId = await ctx.db.insert("bills", {
        tenantId, clientId, year: 2026, month: 10, currency: "USD", lines: [], total: 10_000,
        status: "open", createdAt: 1, updatedAt: 1,
      });
      for (let index = 0; index < 3_501; index += 1) {
        await ctx.db.insert("payments", {
          tenantId, clientId, billId, amount: 1, currency: "USD", method: "cash",
          status: "approved", collectedBy: adminId, createdAt: index,
        });
      }
      return { adminId, clientId };
    });

    const result = await t.withIdentity({ subject: adminId }).query(api.bills.listForClientWithStatePage, {
      clientId, paginationOpts: { numItems: 25, cursor: null },
    });
    expect(result.page[0]).toMatchObject({ paymentSummaryAvailable: false });
    expect(result.page[0]).not.toHaveProperty("paidAmount");
    expect(result.page[0]).not.toHaveProperty("dueAmount");
  });

  it("limits customer reads to their linked client's bills", async () => {
    const t = convexTest(schema, modules);
    const { customerId, ownClientId, foreignClientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign", createdAt: 2 });
      const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
      const ownClientId = await ctx.db.insert("clients", {
        tenantId, userId: customerId, name: "Own", address: "Address", code: "CL-OWN",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId, name: "Foreign", address: "Address", code: "CL-FOREIGN",
        status: "active", balanceDue: 0, createdAt: 2,
      });
      await ctx.db.insert("bills", {
        tenantId, clientId: ownClientId, year: 2026, month: 1, currency: "USD", lines: [],
        total: 1_000, status: "open", createdAt: 1, updatedAt: 1,
      });
      await ctx.db.insert("bills", {
        tenantId: foreignTenantId, clientId: foreignClientId, year: 2026, month: 1, currency: "USD", lines: [],
        total: 1_000, status: "open", createdAt: 2, updatedAt: 2,
      });
      return { customerId, ownClientId, foreignClientId };
    });
    const asCustomer = t.withIdentity({ subject: customerId });

    expect((await asCustomer.query(api.bills.listForClientWithStatePage, {
      clientId: ownClientId, paginationOpts: { numItems: 25, cursor: null },
    })).page).toHaveLength(1);
    expect(await asCustomer.query(api.bills.listForClientWithStatePage, {
      clientId: foreignClientId, paginationOpts: { numItems: 25, cursor: null },
    })).toMatchObject({ page: [], isDone: true });
  });
});
