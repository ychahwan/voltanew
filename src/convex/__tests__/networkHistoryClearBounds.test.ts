// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("switch history clear bounds", () => {
  it("rejects an oversized history before deleting events", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, adminId, switchId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Address", code: "CL-HISTORY",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "Cabinet", code: "EL-HISTORY",
        location: "Address", status: "operational",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId, cabinetId, clientId, code: "SW-HISTORY", cableCode: "CB-HISTORY",
        type: "10A", billingMode: "consumption", status: "active",
      });
      for (let index = 0; index < 5_001; index += 1) {
        await ctx.db.insert("events", {
          tenantId, type: "switch.updated", entity: "switches", entityId: switchId,
          actorId: adminId, at: index, summary: `event ${index}`,
        });
      }
      return { tenantId, adminId, switchId };
    });

    await expect(t.withIdentity({ subject: adminId }).mutation(api.network.clearSwitchHistory, {
      id: switchId,
    })).rejects.toThrow(/safe one-operation clear limit/);
    const remaining = await t.run((ctx) => ctx.db.query("events")
      .withIndex("by_entity", (q) => q.eq("entity", "switches").eq("entityId", switchId))
      .take(5_001));
    expect(remaining).toHaveLength(5_001);
    expect(remaining.every((event) => event.tenantId === tenantId)).toBe(true);
  });
});
