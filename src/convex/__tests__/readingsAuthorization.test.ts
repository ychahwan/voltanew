// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "readingPeriodCounts");
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Reading tenant", createdAt: 1 });
    const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
    const foreignAdminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: foreignTenantId });
    const officeId = await ctx.db.insert("users", { role: "office_operator", tenantId });
    const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId });
    const collectorId = await ctx.db.insert("users", { role: "collector", tenantId });
    const customerId = await ctx.db.insert("users", { role: "customer", tenantId });
    const clientId = await ctx.db.insert("clients", {
      tenantId, name: "Customer", address: "Test", code: "CL-READ",
      status: "active", balanceDue: 0, userId: customerId, createdAt: 1,
    });
    const foreignClientId = await ctx.db.insert("clients", {
      tenantId: foreignTenantId, name: "Foreign", address: "Other", code: "CL-FOREIGN",
      status: "active", balanceDue: 0, createdAt: 2,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId, kind: "electricity", name: "Cabinet", code: "EL-READ",
      location: "Test", status: "operational",
    });
    const foreignCabinetId = await ctx.db.insert("cabinets", {
      tenantId: foreignTenantId, kind: "electricity", name: "Foreign cabinet",
      code: "EL-FOREIGN", location: "Other", status: "operational",
    });
    const switchId = await ctx.db.insert("switches", {
      tenantId, cabinetId, clientId, code: "SW-READ", cableCode: "CB-READ",
      type: "10A", billingMode: "consumption", status: "active",
    });
    const fixedSwitchId = await ctx.db.insert("switches", {
      tenantId, cabinetId, clientId, code: "SW-FIXED", cableCode: "CB-FIXED",
      type: "10A", billingMode: "fixed", status: "active",
    });
    const suspendedSwitchId = await ctx.db.insert("switches", {
      tenantId, cabinetId, clientId, code: "SW-SUSPENDED", cableCode: "CB-SUSPENDED",
      type: "10A", billingMode: "consumption", status: "suspended",
    });
    const foreignSwitchId = await ctx.db.insert("switches", {
      tenantId: foreignTenantId, cabinetId: foreignCabinetId, clientId: foreignClientId,
      code: "SW-FOREIGN", cableCode: "CB-FOREIGN", type: "10A",
      billingMode: "consumption", status: "active",
    });
    await ctx.db.insert("readings", {
      tenantId, switchId, clientId, year: 2026, month: 9,
      prevValue: 0, currValue: 100, kwh: 100, recordedBy: fieldId, createdAt: 1,
    });
    return {
      tenantId, foreignTenantId, adminId, foreignAdminId, officeId, fieldId, collectorId, customerId,
      clientId, foreignClientId, switchId, fixedSwitchId, suspendedSwitchId, foreignSwitchId,
    };
  });
  return { t, ids };
}

const pageArgs = { year: 2026, month: 9, paginationOpts: { numItems: 10, cursor: null } };

describe("reading query authorization", () => {
  it("allows routed staff readers and denies collectors from tenant reading screens", async () => {
    const { t, ids } = await fixture();
    for (const userId of [ids.adminId, ids.officeId, ids.fieldId]) {
      const staff = t.withIdentity({ subject: userId });
      await expect(staff.query(api.readings.listByPeriodPage, pageArgs)).resolves.toMatchObject({
        page: [expect.objectContaining({ switchId: ids.switchId })],
      });
      await expect(staff.query(api.readings.worksheet, pageArgs)).resolves.toMatchObject({ page: expect.any(Array) });
      await expect(staff.query(api.readings.searchActiveConsumptionSwitches, { q: "SW-READ" }))
        .resolves.toHaveLength(1);
    }

    const collector = t.withIdentity({ subject: ids.collectorId });
    await expect(collector.query(api.readings.listByPeriod, { year: 2026, month: 9 }))
      .rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.readings.listByPeriodPage, pageArgs)).rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.readings.worksheet, pageArgs)).rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.readings.searchActiveConsumptionSwitches, { q: "SW-READ" }))
      .rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.readings.forSwitchPage, {
      switchId: ids.switchId,
      paginationOpts: { numItems: 10, cursor: null },
    })).rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.readings.forSwitch, { switchId: ids.switchId }))
      .rejects.toThrow(/Forbidden/);

    const foreignSwitchPage = await t.withIdentity({ subject: ids.adminId }).query(api.readings.forSwitchPage, {
      switchId: ids.foreignSwitchId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(foreignSwitchPage.page).toEqual([]);
  });

  it("limits client reading history to the linked customer or client managers", async () => {
    const { t, ids } = await fixture();
    await expect(t.withIdentity({ subject: ids.customerId }).query(api.readings.listByClient, {
      clientId: ids.clientId,
    })).resolves.toHaveLength(1);
    await expect(t.withIdentity({ subject: ids.officeId }).query(api.readings.listByClient, {
      clientId: ids.clientId,
    })).resolves.toHaveLength(1);
    for (const userId of [ids.collectorId, ids.fieldId]) {
      await expect(t.withIdentity({ subject: userId }).query(api.readings.listByClient, {
        clientId: ids.clientId,
      })).rejects.toThrow(/Forbidden/);
    }
    await expect(t.withIdentity({ subject: ids.customerId }).query(api.readings.listByClient, {
      clientId: ids.foreignClientId,
    })).resolves.toEqual([]);
  });
});

describe("reading write invariants", () => {
  it("accepts a consumption reading and rejects fixed, suspended, or foreign switches", async () => {
    const { t, ids } = await fixture();
    const field = t.withIdentity({ subject: ids.fieldId });
    await expect(field.mutation(api.readings.record, {
      switchId: ids.switchId, year: 2026, month: 10, currValue: 150,
    })).resolves.toBeTruthy();

    await expect(field.mutation(api.readings.record, {
      switchId: ids.fixedSwitchId, year: 2026, month: 10, currValue: 150,
    })).rejects.toThrow(/Fixed-billing/);
    await expect(field.mutation(api.readings.record, {
      switchId: ids.suspendedSwitchId, year: 2026, month: 10, currValue: 150,
    })).rejects.toThrow(/not active/);
    await expect(field.mutation(api.readings.record, {
      switchId: ids.foreignSwitchId, year: 2026, month: 10, currValue: 150,
    })).rejects.toThrow(/not found in your tenant/);

    const created = await t.run((ctx) => ctx.db.query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", ids.switchId)).collect());
    expect(created).toHaveLength(2);
    expect(created.find((row) => row.month === 10)).toMatchObject({ prevValue: 100, currValue: 150, kwh: 50 });
    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "reading.recorded",
      actorId: ids.fieldId,
      clientId: ids.clientId,
      entityId: created.find((row) => row.month === 10)?._id,
    });
  });

  it("audits worksheet corrections and reading removal with the acting user", async () => {
    const { t, ids } = await fixture();
    const field = t.withIdentity({ subject: ids.fieldId });
    const readingId = await field.mutation(api.readings.record, {
      switchId: ids.switchId,
      year: 2026,
      month: 10,
      currValue: 150,
    });
    await field.mutation(api.readings.setReading, {
      switchId: ids.switchId,
      year: 2026,
      month: 10,
      currValue: 175,
    });
    await field.mutation(api.readings.update, { id: readingId, currValue: 190 });
    await field.mutation(api.readings.remove, { id: readingId });

    const events = await t.run((ctx) => ctx.db.query("events").collect());
    expect(events.map((event) => event.type)).toEqual([
      "reading.recorded",
      "reading.corrected",
      "reading.corrected",
      "reading.deleted",
    ]);
    expect(events.every((event) => event.actorId === ids.fieldId)).toBe(true);
    expect(events[events.length - 1]).toMatchObject({
      entityId: readingId,
      clientId: ids.clientId,
      summary: expect.stringContaining("190"),
    });
  });

  it("rejects unapproved roles and malformed periods before creating readings", async () => {
    const { t, ids } = await fixture();
    await expect(t.withIdentity({ subject: ids.collectorId }).mutation(api.readings.record, {
      switchId: ids.switchId, year: 2026, month: 10, currValue: 150,
    })).rejects.toThrow(/Forbidden/);
    for (const invalid of [
      { year: 2026.5, month: 10 },
      { year: 1899, month: 10 },
      { year: 2026, month: 13 },
      { year: 2026, month: 10.5 },
    ]) {
      await expect(t.withIdentity({ subject: ids.fieldId }).mutation(api.readings.record, {
        switchId: ids.switchId, ...invalid, currValue: 150,
      })).rejects.toThrow(/Invalid reading period/);
    }
    const readings = await t.run((ctx) => ctx.db.query("readings")
      .withIndex("by_switch_period", (q) => q.eq("switchId", ids.switchId)).collect());
    expect(readings).toHaveLength(1);
  });

  it("fails closed instead of returning a partial legacy period list", async () => {
    const { t, ids } = await fixture();
    await t.run(async (ctx) => {
      for (let index = 0; index < 250; index += 1) {
        await ctx.db.insert("readings", {
          tenantId: ids.tenantId,
          switchId: ids.switchId,
          clientId: ids.clientId,
          year: 2026,
          month: 9,
          prevValue: index,
          currValue: index + 1,
          kwh: 1,
          recordedBy: ids.fieldId,
          createdAt: index + 2,
        });
      }
    });
    await expect(t.withIdentity({ subject: ids.adminId }).query(api.readings.listByPeriod, {
      year: 2026,
      month: 9,
    })).rejects.toThrow(/safe 250-row limit/);
  });

  it("prevents corrupt cross-tenant reading links from rebasing foreign history", async () => {
    const { t, ids } = await fixture();
    const rows = await t.run(async (ctx) => {
      const corruptReadingId = await ctx.db.insert("readings", {
        tenantId: ids.tenantId,
        switchId: ids.foreignSwitchId,
        clientId: ids.clientId,
        year: 2026,
        month: 8,
        prevValue: 0,
        currValue: 50,
        kwh: 50,
        recordedBy: ids.fieldId,
        createdAt: 2,
      });
      const foreignReadingId = await ctx.db.insert("readings", {
        tenantId: ids.foreignTenantId,
        switchId: ids.foreignSwitchId,
        clientId: ids.foreignClientId,
        year: 2026,
        month: 9,
        prevValue: 0,
        currValue: 100,
        kwh: 100,
        recordedBy: ids.foreignAdminId,
        createdAt: 3,
      });
      return { corruptReadingId, foreignReadingId };
    });
    const asAdmin = t.withIdentity({ subject: ids.adminId });

    await expect(asAdmin.mutation(api.readings.update, {
      id: rows.corruptReadingId,
      currValue: 60,
    })).rejects.toThrow(/tenant association is inconsistent/);
    await expect(asAdmin.mutation(api.readings.remove, {
      id: rows.corruptReadingId,
    })).rejects.toThrow(/tenant association is inconsistent/);

    await expect(t.run((ctx) => ctx.db.get(rows.corruptReadingId))).resolves.toMatchObject({ currValue: 50 });
    await expect(t.run((ctx) => ctx.db.get(rows.foreignReadingId))).resolves.toMatchObject({
      tenantId: ids.foreignTenantId,
      prevValue: 0,
      currValue: 100,
      kwh: 100,
    });
  });
});
