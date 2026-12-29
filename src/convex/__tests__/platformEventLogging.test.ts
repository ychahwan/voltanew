// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import { writeEvent } from "../events";
import schema from "../schema";
import { modules } from "../test.setup";

describe("platform event logging setting", () => {
  it("defaults to enabled, restricts changes to platform admins, and gates event writes", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, platformAdminId, tenantAdminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const platformAdminId = await ctx.db.insert("users", { role: "platform_admin" });
      const tenantAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      return { tenantId, platformAdminId, tenantAdminId };
    });

    await expect(
      t.withIdentity({ subject: tenantAdminId }).query(api.platform.eventLoggingSettings, {}),
    ).rejects.toThrow();
    await expect(
      t.withIdentity({ subject: tenantAdminId }).mutation(api.platform.setEventLoggingEnabled, {
        enabled: false,
      }),
    ).rejects.toThrow();

    const platform = t.withIdentity({ subject: platformAdminId });
    expect(await platform.query(api.platform.eventLoggingSettings, {})).toEqual({ eventsEnabled: true });
    await platform.mutation(api.platform.setEventLoggingEnabled, { enabled: false });
    await t.run(async (ctx) => {
      await writeEvent(ctx, {
        tenantId,
        type: "test.created",
        entity: "test",
        entityId: "test-1",
        at: 2,
      });
      expect(await ctx.db.query("events").collect()).toEqual([]);
    });

    await platform.mutation(api.platform.setEventLoggingEnabled, { enabled: true });
    await t.run(async (ctx) => {
      await writeEvent(ctx, {
        tenantId,
        type: "test.created",
        entity: "test",
        entityId: "test-2",
        at: 3,
      });
      expect((await ctx.db.query("events").collect()).map((event) => event.entityId)).toEqual([
        "test-2",
      ]);
    });
  });
});
