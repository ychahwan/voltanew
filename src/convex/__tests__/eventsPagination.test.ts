// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("settings audit pagination", () => {
  it("clamps pages, preserves newest-first cursor traversal, and stays tenant scoped", async () => {
    const t = convexTest(schema, modules);
    const { adminId, tenantId, foreignEventId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "History page tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign history tenant", createdAt: 2 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId, name: "History admin" });
      for (let index = 0; index < 65; index += 1) {
        await ctx.db.insert("events", {
          tenantId,
          type: "settings.price_changed",
          entity: "settings",
          entityId: "settings-a",
          actorId: adminId,
          at: index + 1,
          summary: `Price per kWh: ${index} → ${index + 1}`,
        });
      }
      const foreignEventId = await ctx.db.insert("events", {
        tenantId: foreignTenantId,
        type: "settings.price_changed",
        entity: "settings",
        entityId: "settings-foreign",
        at: 100,
        summary: "Foreign price update",
      });
      return { adminId, tenantId, foreignEventId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.events.settingsChangesCount, {})).resolves.toEqual({
      totalRecordCount: 65,
    });
    const first = await asAdmin.query(api.events.settingsChangesPage, {
      paginationOpts: { numItems: 500, cursor: null },
    });
    expect(first.page).toHaveLength(50);
    expect(first.isDone).toBe(false);
    expect(first.page[0]?.summary).toContain("64 → 65");
    expect(first.page.every((event) => event.actorName === "History admin")).toBe(true);
    expect(first.page.some((event) => event._id === foreignEventId)).toBe(false);

    const second = await asAdmin.query(api.events.settingsChangesPage, {
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(15);
    expect(second.isDone).toBe(true);
    expect(new Set([...first.page, ...second.page].map((event) => event._id)).size).toBe(65);
    expect(second.page[second.page.length - 1]?.summary).toContain("0 → 1");

    const customerId = await t.run((ctx) => ctx.db.insert("users", { role: "customer", tenantId }));
    await expect(t.withIdentity({ subject: customerId }).query(api.events.settingsChangesPage, {
      paginationOpts: { numItems: 25, cursor: null },
    })).resolves.toMatchObject({ page: [], isDone: true });
  });
});
