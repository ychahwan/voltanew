// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

describe("Overview Convex pagination runtime", () => {
  it("uses the tenant index, clamps page size, and follows real Convex cursors", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Runtime tenant",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        name: "Runtime admin",
        phone: "+15550000001",
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 260; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Test address",
          code: `CL-${index}`,
          status: index % 2 === 0 ? "active" : "suspended",
          balanceDue: 0,
          createdAt: index,
        });
        await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: `Cabinet ${index}`,
          code: `CAB-${index}`,
          location: "Test location",
          status: index % 2 === 0 ? "operational" : "maintenance",
        });
      }
      return { tenantId, adminId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });

    await expect(asAdmin.query(api.overview.summary, {})).resolves.toEqual({
      available: true,
      clientCount: 260,
      activeClients: 130,
      cabinetCount: 260,
      attentionCabinets: 130,
      offlineCabinetCount: 0,
      maintenanceCabinetCount: 130,
    });

    const clientPage = await asAdmin.query(api.overview.clientStatuses, {
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    const cabinetPage = await asAdmin.query(api.overview.cabinetStatuses, {
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(clientPage.page).toHaveLength(250);
    expect(cabinetPage.page).toHaveLength(250);
    expect(clientPage.isDone).toBe(false);
    expect(cabinetPage.isDone).toBe(false);
    expect(JSON.stringify(clientPage)).not.toContain("Client ");
    expect(JSON.stringify(cabinetPage)).not.toContain("CAB-");

    const nextClients = await asAdmin.query(api.overview.clientStatuses, {
      paginationOpts: { numItems: 250, cursor: clientPage.continueCursor },
    });
    const nextCabinets = await asAdmin.query(api.overview.cabinetStatuses, {
      paginationOpts: { numItems: 250, cursor: cabinetPage.continueCursor },
    });
    expect(nextClients.page).toHaveLength(10);
    expect(nextCabinets.page).toHaveLength(10);
    expect(nextClients.isDone).toBe(true);
    expect(nextCabinets.isDone).toBe(true);

    const customerId = await t.run((ctx) =>
      ctx.db.insert("users", {
        role: "customer",
        tenantId,
      }),
    );
    const asCustomer = t.withIdentity({ subject: customerId });
    await expect(
      asCustomer.query(api.overview.clientStatuses, {
        paginationOpts: { numItems: 250, cursor: null },
      }),
    ).resolves.toEqual({ page: [], isDone: true, continueCursor: "" });
  });

  it("fails closed at the summary ceiling instead of subscribing to every customer", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Large tenant",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        name: "Large tenant admin",
        phone: "+15550000003",
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 1_001; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Test address",
          code: `CL-${index}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      return adminId;
    });

    await expect(
      t.withIdentity({ subject: adminId }).query(api.overview.summary, {}),
    ).resolves.toEqual({ available: false, reason: "rollup_required" });
  });

  it("paginates real bill/payment indexes beyond the former six-month cap", async () => {
    const t = convexTest(schema, modules);
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Billing tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        name: "Billing admin",
        phone: "+15550000002",
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 260; index += 1) {
        const clientId = await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Test address",
          code: `CL-${index}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
        await ctx.db.insert("bills", {
          tenantId,
          clientId,
          year,
          month,
          currency: "USD",
          lines: [],
          total: 100,
          status: "open",
          createdAt: index,
          updatedAt: index,
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Foreign address",
        code: "CL-FOREIGN",
        status: "active",
        balanceDue: 0,
        createdAt: 999,
      });
      await ctx.db.insert("bills", {
        tenantId: foreignTenantId,
        clientId: foreignClientId,
        year,
        month,
        currency: "USD",
        lines: [],
        total: 900,
        status: "open",
        createdAt: 999,
        updatedAt: 999,
      });
      return { adminId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    const rows: { kind: string; total?: number }[] = [];
    let cursor: string | null = null;
    let isDone = false;
    while (!isDone) {
      const page: {
        page: Array<{ kind: string; total?: number }>;
        continueCursor: string;
        isDone: boolean;
      } = await asAdmin.query(api.bills.analyticsPage, {
        year,
        month,
        paginationOpts: { numItems: 5_000, cursor },
      });
      expect(page.page.length).toBeLessThanOrEqual(50);
      rows.push(...page.page);
      cursor = page.continueCursor;
      isDone = page.isDone;
    }
    expect(rows).toHaveLength(260);
    expect(rows.every((row) => row.kind === "bill" && row.total === 100)).toBe(
      true,
    );
  });
});
