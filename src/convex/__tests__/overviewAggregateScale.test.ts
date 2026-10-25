// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import migrations from "@convex-dev/migrations/test";
import { convexTest } from "convex-test";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import schema from "../schema";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { modules } from "../test.setup";

describe("overview aggregate rollups at tenant scale", () => {
  it("backfills beyond the former read ceiling and tracks later status changes", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "clientCounts");
    aggregate.register(t, "cabinetCounts");
    migrations.register(t);

    const { adminId, clientId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Large tenant",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign tenant",
        createdAt: 2,
      });
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Other address",
        code: "CL-FOREIGN",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "electricity",
        name: "Foreign cabinet",
        code: "CAB-FOREIGN",
        location: "Other location",
        status: "operational",
      });
      let clientId: Id<"clients"> | undefined;
      let cabinetId: Id<"cabinets"> | undefined;
      for (let index = 0; index < 1_005; index += 1) {
        const insertedClientId = await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Test address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status:
            index < 700 ? "active" : index < 900 ? "suspended" : "archived",
          balanceDue: 0,
          createdAt: index,
        });
        const insertedCabinetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: `Cabinet ${index}`,
          code: `CAB-${index}`,
          location: "Test location",
          status:
            index < 800
              ? "operational"
              : index < 950
                ? "maintenance"
                : "offline",
        });
        if (index === 0) {
          clientId = insertedClientId;
          cabinetId = insertedCabinetId;
        }
      }
      if (!clientId || !cabinetId)
        throw new Error("Scale fixture was not created");
      return { adminId, clientId, cabinetId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).query(api.overview.summary, {}),
    ).resolves.toEqual({ available: false, reason: "rollup_required" });

    const runClientBackfill = makeFunctionReference<"mutation">(
      "overviewRollups:backfillClients",
    );
    const runCabinetBackfill = makeFunctionReference<"mutation">(
      "overviewRollups:backfillCabinets",
    );
    await t.mutation(runClientBackfill, {});
    await t.mutation(runCabinetBackfill, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }

    await t.mutation(runClientBackfill, {});
    await t.mutation(runCabinetBackfill, {});
    vi.useFakeTimers();
    try {
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    } finally {
      vi.useRealTimers();
    }

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.overview.summary, {})).resolves.toEqual({
      available: true,
      clientCount: 1_005,
      activeClients: 700,
      cabinetCount: 1_005,
      attentionCabinets: 205,
      offlineCabinetCount: 55,
      maintenanceCabinetCount: 150,
    });

    await asAdmin.mutation(api.clients.update, {
      id: clientId,
      status: "suspended",
    });
    await asAdmin.mutation(api.cabinets.update, {
      id: cabinetId,
      status: "offline",
    });
    await expect(asAdmin.query(api.overview.summary, {})).resolves.toEqual({
      available: true,
      clientCount: 1_005,
      activeClients: 699,
      cabinetCount: 1_005,
      attentionCabinets: 206,
      offlineCabinetCount: 56,
      maintenanceCabinetCount: 150,
    });
  }, 30_000);
});
