// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

function createTest() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "readingPeriodCounts");
  return t;
}

describe("reading import scale safety", () => {
  it("resolves only submitted codes in a tenant with a large switch directory", async () => {
    const t = createTest();
    const { adminId, tenantId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Large tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Import client",
        address: "Test",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Import cabinet",
        code: "EL-1",
        location: "Test",
        status: "operational",
      });
      for (let index = 0; index < 1_200; index += 1) {
        await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: `UNRELATED-${String(index).padStart(4, "0")}`,
          cableCode: "EL-1",
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
      }
      await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId,
        code: "MATCH-1",
        cableCode: "EL-1",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      return { adminId, tenantId, clientId };
    });

    const result = await t.withIdentity({ subject: adminId }).mutation(api.readings.importReadings, {
      year: 2026,
      month: 10,
      rows: [{ switchCode: " match-1 ", currValue: 123 }],
    });
    expect(result).toEqual([{ switchCode: "MATCH-1", ok: true, kwh: 123 }]);

    const readings = await t.run((ctx) => ctx.db.query("readings").collect());
    expect(readings).toHaveLength(1);
    expect(readings[0]).toMatchObject({ tenantId, clientId, year: 2026, month: 10, currValue: 123 });
    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "reading.recorded",
      actorId: adminId,
      clientId,
      entityId: readings[0]?._id,
    });
  });

  it("fails a submitted row closed if legacy duplicate switch codes exist", async () => {
    const t = createTest();
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Duplicate tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Duplicate client",
        address: "Test",
        code: "CL-1",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Duplicate cabinet",
        code: "EL-1",
        location: "Test",
        status: "operational",
      });
      for (let index = 0; index < 2; index += 1) {
        await ctx.db.insert("switches", {
          tenantId,
          cabinetId,
          clientId,
          code: "DUP-1",
          cableCode: "EL-1",
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
      }
      return adminId;
    });

    const result = await t.withIdentity({ subject: adminId }).mutation(api.readings.importReadings, {
      year: 2026,
      month: 10,
      rows: [{ switchCode: "DUP-1", currValue: 1 }],
    });
    expect(result).toEqual([{
      switchCode: "DUP-1",
      ok: false,
      error: "Duplicate switch code in tenant; contact an administrator",
    }]);
  });

  it("keeps expected chain-validation errors row-local without hiding database write failures", async () => {
    const t = createTest();
    const { adminId, tenantId, clientId, invalidSwitchId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Partial import", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Client", address: "Test", code: "CL-PARTIAL",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "Cabinet", code: "EL-PARTIAL",
        location: "Test", status: "operational",
      });
      const invalidSwitchId = await ctx.db.insert("switches", {
        tenantId, cabinetId, clientId, code: "INVALID-CHAIN", cableCode: "EL-PARTIAL",
        type: "10A", billingMode: "consumption", status: "active",
      });
      await ctx.db.insert("switches", {
        tenantId, cabinetId, clientId, code: "VALID-CHAIN", cableCode: "EL-PARTIAL",
        type: "10A", billingMode: "consumption", status: "active",
      });
      await ctx.db.insert("readings", {
        tenantId, switchId: invalidSwitchId, clientId, year: 2025, month: 12,
        prevValue: 0, currValue: 500, kwh: 500, recordedBy: adminId, createdAt: 1,
      });
      return { adminId, tenantId, clientId, invalidSwitchId };
    });

    const result = await t.withIdentity({ subject: adminId }).mutation(api.readings.importReadings, {
      year: 2026,
      month: 1,
      rows: [
        { switchCode: "INVALID-CHAIN", currValue: 400 },
        { switchCode: "VALID-CHAIN", currValue: 123 },
      ],
    });
    expect(result).toEqual([
      {
        switchCode: "INVALID-CHAIN",
        ok: false,
        error: "Reading 1/2026 (400) is below the prior meter value (500)",
      },
      { switchCode: "VALID-CHAIN", ok: true, kwh: 123 },
    ]);

    const readings = await t.run((ctx) => ctx.db.query("readings").collect());
    expect(readings).toHaveLength(2);
    expect(readings.find((reading) => reading.switchId === invalidSwitchId)).toMatchObject({
      tenantId, clientId, year: 2025, currValue: 500, kwh: 500,
    });
    expect(readings.find((reading) => reading.switchId !== invalidSwitchId)).toMatchObject({
      tenantId, clientId, year: 2026, month: 1, currValue: 123, kwh: 123,
    });
  });

  it("rejects invalid year/month input even when the import has no rows", async () => {
    const t = createTest();
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Period validation", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      return { adminId };
    });

    await expect(t.withIdentity({ subject: adminId }).mutation(api.readings.importReadings, {
      year: 1899,
      month: 0,
      rows: [],
    })).rejects.toThrow(/Invalid reading period/);
  });

  it("stops the import before its conservative aggregate write budget is exceeded", async () => {
    const t = createTest();
    const { adminId, switchIds } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Write-budget tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Budget client", address: "Test", code: "CL-BUDGET",
        status: "active", balanceDue: 0, createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "Budget cabinet", code: "EL-BUDGET",
        location: "Test", status: "operational",
      });
      const switchIds = [];
      for (let switchNumber = 0; switchNumber < 7; switchNumber += 1) {
        const switchId = await ctx.db.insert("switches", {
          tenantId, cabinetId, clientId, code: `BUDGET-${switchNumber}`, cableCode: "EL-BUDGET",
          type: "10A", billingMode: "consumption", status: "active",
        });
        switchIds.push(switchId);
        for (let index = 0; index < 1_000; index += 1) {
          await ctx.db.insert("readings", {
            tenantId, clientId, switchId,
            year: 1900 + Math.floor(index / 12), month: (index % 12) + 1,
            prevValue: index, currValue: index + 1, kwh: 1,
            recordedBy: adminId, createdAt: index,
          });
        }
      }
      return { adminId, switchIds };
    });

    const result = await t.withIdentity({ subject: adminId }).mutation(api.readings.importReadings, {
      year: 2026,
      month: 1,
      rows: switchIds.map((_, index) => ({ switchCode: `BUDGET-${index}`, currValue: 1_001 })),
    });
    expect(result).toHaveLength(7);
    expect(result.slice(0, 6).every((row) => row.ok)).toBe(true);
    expect(result[6]).toMatchObject({
      switchCode: "BUDGET-6",
      ok: false,
      error: expect.stringMatching(/safe transaction write budget/),
    });

    const imported = await t.run(async (ctx) => Promise.all(switchIds.map((switchId) =>
      ctx.db.query("readings")
        .withIndex("by_switch_period", (q) => q.eq("switchId", switchId).eq("year", 2026).eq("month", 1))
        .first(),
    )));
    expect(imported.filter(Boolean)).toHaveLength(6);
    expect(imported[6]).toBeNull();
  });
});
