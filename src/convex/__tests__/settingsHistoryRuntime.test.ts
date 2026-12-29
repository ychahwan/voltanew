// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "History A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "History B", createdAt: 2 });
    const admin = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const office = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const platform = await ctx.db.insert("users", { role: "platform_admin", tenantId: tenantA });
    const settingsIds = [];
    for (const tenantId of [tenantA, tenantB]) {
      settingsIds.push(await ctx.db.insert("settings", {
        tenantId, currency: "USD", defaultCablePrice: 500,
        stationStatus: "operational", usdToLbpRate: 89000, billDueDays: 20,
      }));
    }
    return { tenantA, tenantB, admin, office, platform, settingsIds };
  });
  return { t, ids, admin: t.withIdentity({ subject: ids.admin }) };
}

describe("settings history through registered mutations", () => {
  it("records exchange-rate changes in the owning tenant's paginated history", async () => {
    const { t, ids, admin } = await fixture();
    await admin.mutation(api.settings.update, { usdToLbpRate: 89_700 });
    const history = await admin.query(api.events.settingsChangesPage, {
      paginationOpts: { cursor: null, numItems: 50 },
    });
    expect(history.page).toHaveLength(1);
    expect(history.page[0].summary).toBe("USD → LBP rate: 89000 → 89700 LBP per USD");
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.settingsIds[0]))?.usdToLbpRate).toBe(89_700);
      expect((await ctx.db.get(ids.settingsIds[1]))?.usdToLbpRate).toBe(89000);
      expect(await ctx.db.query("events").collect()).toMatchObject([
        { tenantId: ids.tenantA, actorId: ids.admin, type: "settings.price_changed" },
      ]);
    });
    // Re-saving an unchanged value, or omitting it, must not invent a change.
    await admin.mutation(api.settings.update, { usdToLbpRate: 89_700 });
    await admin.mutation(api.settings.update, {});
    expect(await t.run((ctx) => ctx.db.query("events").collect())).toHaveLength(1);
  });

  it("records currency and payment-term changes once, with their previous values", async () => {
    const { t, admin } = await fixture();
    await admin.mutation(api.settings.update, { currency: "LBP", billDueDays: 30 });
    const summaries = (await t.run((ctx) => ctx.db.query("events").collect()))
      .map((event) => event.summary);
    expect(summaries).toEqual(expect.arrayContaining([
      "Billing currency: USD → LBP",
      "Bill due days: 20 → 30",
    ]));
    expect(summaries).toHaveLength(2);
    await admin.mutation(api.settings.update, { currency: "LBP", billDueDays: 30 });
    expect(await t.run((ctx) => ctx.db.query("events").collect())).toHaveLength(2);
  });

  it("attributes platform overrides to the target workspace and acting administrator", async () => {
    const { t, ids } = await fixture();
    await t.withIdentity({ subject: ids.platform }).mutation(api.settings.update, {
      tenantId: ids.tenantB, usdToLbpRate: 90_000,
    });
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.settingsIds[0]))?.usdToLbpRate).toBe(89000);
      expect((await ctx.db.get(ids.settingsIds[1]))?.usdToLbpRate).toBe(90_000);
      expect(await ctx.db.query("events").collect()).toMatchObject([
        { tenantId: ids.tenantB, actorId: ids.platform, type: "settings.price_changed" },
      ]);
    });
  });

  it("rejects unauthorized or archived-workspace changes without settings or audit writes", async () => {
    const { t, ids } = await fixture();
    await expect(t.mutation(api.settings.update, { usdToLbpRate: null }))
      .rejects.toThrow(/Not authenticated/);
    await expect(t.withIdentity({ subject: ids.office }).mutation(api.settings.update, {
      usdToLbpRate: null,
    })).rejects.toThrow(/Forbidden/);
    await t.run((ctx) => ctx.db.patch(ids.tenantA, { archived: true }));
    await expect(t.withIdentity({ subject: ids.admin }).mutation(api.settings.update, {
      usdToLbpRate: null,
    })).rejects.toThrow(/archived/);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.settingsIds[0]))?.usdToLbpRate).toBe(89000);
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });
  });
});
