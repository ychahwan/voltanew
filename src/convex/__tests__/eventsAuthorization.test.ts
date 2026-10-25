// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
    const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const platformAdminId = await ctx.db.insert("users", { role: "platform_admin", tenantId: tenantA });
    const operatorId = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
    const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA });
    const collectorId = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const customerId = await ctx.db.insert("users", { role: "customer", tenantId: tenantA });
    const foreignActorId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: tenantB,
      name: "Foreign actor",
      phone: "+15550000000",
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA,
      name: "Local client",
      address: "Address",
      code: "CL-A",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB,
      name: "Foreign client",
      address: "Address",
      code: "CL-B",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    const cabinetA = await ctx.db.insert("cabinets", {
      tenantId: tenantA,
      kind: "electricity",
      name: "Local cabinet",
      code: "CAB-A",
      location: "Site A",
      status: "operational",
    });
    const cabinetB = await ctx.db.insert("cabinets", {
      tenantId: tenantB,
      kind: "electricity",
      name: "Foreign cabinet",
      code: "CAB-B",
      location: "Site B",
      status: "operational",
    });
    const switchA = await ctx.db.insert("switches", {
      tenantId: tenantA,
      cabinetId: cabinetA,
      clientId: clientA,
      code: "SW-A",
      cableCode: "WIRE-A",
      type: "10A",
      billingMode: "fixed",
      status: "active",
    });
    const cableA = await ctx.db.insert("tvCables", {
      tenantId: tenantA,
      cabinetId: cabinetA,
      clientId: clientA,
      code: "TV-A",
      status: "active",
    });
    const localEventId = await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "settings.price_changed",
      entity: "settings",
      entityId: "settings-a",
      actorId: adminId,
      at: 10,
      summary: "Local event",
    });
    const localOtherTypeId = await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "bill.created",
      entity: "bills",
      entityId: "bill-a",
      actorId: adminId,
      at: 11,
      summary: "Local bill event",
    });
    const foreignEventId = await ctx.db.insert("events", {
      tenantId: tenantB,
      type: "settings.price_changed",
      entity: "settings",
      entityId: "settings-b",
      at: 12,
      summary: "Foreign event",
    });
    const localClientEventId = await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "client.updated",
      entity: "clients",
      entityId: clientA,
      clientId: clientA,
      at: 13,
      summary: "Client change",
    });
    await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "cabinet.updated",
      entity: "cabinets",
      entityId: cabinetA,
      at: 14,
      summary: "Cabinet change",
    });
    await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "switch.updated",
      entity: "switches",
      entityId: switchA,
      at: 15,
      summary: "Switch change",
    });
    await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "tvCable.updated",
      entity: "tvCables",
      entityId: cableA,
      at: 16,
      summary: "Cable change",
    });
    await ctx.db.insert("events", {
      tenantId: tenantA,
      type: "cabinet.updated",
      entity: "cabinets",
      entityId: cabinetA,
      actorId: foreignActorId,
      at: 17,
      summary: "Foreign actor event",
    });
    return {
      tenantA,
      tenantB,
      adminId,
      platformAdminId,
      operatorId,
      fieldId,
      collectorId,
      customerId,
      localEventId,
      localOtherTypeId,
      localClientEventId,
      foreignEventId,
      clientA,
      clientB,
      cabinetA,
      cabinetB,
      switchA,
      cableA,
    };
  });
  return { t, ...ids };
}

describe("audit history deletion authorization", () => {
  it("deletes selected local events and ignores mixed-tenant IDs", async () => {
    const { t, adminId, localEventId, foreignEventId } = await setup();
    const removed = await t.withIdentity({ subject: adminId }).mutation(api.events.removeMany, {
      ids: [localEventId, foreignEventId],
    });

    expect(removed).toEqual({ removed: 1 });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(localEventId)).toBeNull();
      expect(await ctx.db.get(foreignEventId)).not.toBeNull();
    });
  });

  it("limits typed and untyped bulk deletion to the active tenant", async () => {
    const { t, adminId, localEventId, localOtherTypeId, foreignEventId } = await setup();
    const admin = t.withIdentity({ subject: adminId });

    await expect(admin.mutation(api.events.removeAll, { type: "settings.price_changed" }))
      .resolves.toEqual({ removed: 1 });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(localEventId)).toBeNull();
      expect(await ctx.db.get(localOtherTypeId)).not.toBeNull();
      expect(await ctx.db.get(foreignEventId)).not.toBeNull();
    });

    await expect(admin.mutation(api.events.removeAll, {})).resolves.toEqual({ removed: 6 });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(localOtherTypeId)).toBeNull();
      expect(await ctx.db.get(foreignEventId)).not.toBeNull();
    });
  });

  it("denies non-admin staff from selected and bulk history deletion", async () => {
    const { t, operatorId, localEventId } = await setup();
    const operator = t.withIdentity({ subject: operatorId });

    await expect(operator.mutation(api.events.removeMany, { ids: [localEventId] }))
      .rejects.toThrow(/Forbidden/);
    await expect(operator.mutation(api.events.removeAll, {}))
      .rejects.toThrow(/Forbidden/);
    await t.run(async (ctx) => {
      expect(await ctx.db.get(localEventId)).not.toBeNull();
    });
  });
});

describe("recent activity authorization", () => {
  it("rejects unauthenticated access to tenant-wide audit feeds", async () => {
    const { t } = await setup();
    const paginationOpts = { numItems: 25, cursor: null };

    await expect(t.query(api.events.recent, {})).rejects.toThrow(/Not authenticated/);
    await expect(t.query(api.events.settingsChanges, {})).rejects.toThrow(/Not authenticated/);
    await expect(t.query(api.events.settingsChangesPage, { paginationOpts }))
      .rejects.toThrow(/Not authenticated/);
    await expect(t.query(api.events.settingsChangesCount, {}))
      .rejects.toThrow(/Not authenticated/);
  });

  it("limits the tenant-wide event feed to tenant and platform administrators", async () => {
    const { t, tenantA, adminId, platformAdminId, operatorId, fieldId, collectorId, customerId } = await setup();

    const adminEvents = await t.withIdentity({ subject: adminId }).query(api.events.recent, {});
    expect(adminEvents.length).toBeGreaterThan(0);
    expect(adminEvents.every((event) => event.tenantId === tenantA)).toBe(true);
    await expect(
      t.withIdentity({ subject: platformAdminId }).query(api.events.recent, {}),
    ).resolves.toHaveLength(adminEvents.length);

    for (const userId of [operatorId, fieldId, collectorId, customerId]) {
      await expect(
        t.withIdentity({ subject: userId }).query(api.events.recent, {}),
      ).resolves.toEqual([]);
    }
  });

  it("keeps settings audit history private to tenant and platform administrators", async () => {
    const { t, adminId, platformAdminId, operatorId, fieldId, collectorId, customerId } = await setup();
    const paginationOpts = { numItems: 25, cursor: null };

    for (const userId of [adminId, platformAdminId]) {
      const admin = t.withIdentity({ subject: userId });
      await expect(admin.query(api.events.settingsChanges, {})).resolves.toHaveLength(1);
      await expect(admin.query(api.events.settingsChangesPage, { paginationOpts }))
        .resolves.toMatchObject({ page: [expect.objectContaining({ summary: "Local event" })] });
      await expect(admin.query(api.events.settingsChangesCount, {}))
        .resolves.toEqual({ totalRecordCount: 1 });
    }

    for (const userId of [operatorId, fieldId, collectorId, customerId]) {
      const limited = t.withIdentity({ subject: userId });
      await expect(limited.query(api.events.settingsChanges, {})).resolves.toEqual([]);
      await expect(limited.query(api.events.settingsChangesPage, { paginationOpts }))
        .resolves.toMatchObject({ page: [], isDone: true });
      await expect(limited.query(api.events.settingsChangesCount, {})).resolves.toBeNull();
    }
  });
});

describe("entity history authorization", () => {
  it("scopes client asset history and clearing by tenant before applying bounds", async () => {
    const { t, tenantA, tenantB, adminId, clientA, cableA, localClientEventId } = await setup();
    const localCableEventId = await t.run((ctx) => ctx.db.insert("events", {
      tenantId: tenantA,
      type: "tvCable.updated",
      entity: "tvCables",
      entityId: cableA,
      clientId: clientA,
      at: 20,
      summary: "Local cable event",
    }));
    const foreignLinkedEventIds = await t.run(async (ctx) => {
      const ids = [];
      for (let index = 0; index < 101; index += 1) {
        ids.push(await ctx.db.insert("events", {
          tenantId: tenantB,
          type: "tvCable.updated",
          entity: "tvCables",
          entityId: `foreign-cable-${index}`,
          clientId: clientA,
          at: 100 + index,
          summary: "Corrupt foreign client link",
        }));
      }
      return ids;
    });
    const admin = t.withIdentity({ subject: adminId });

    const history = await admin.query(api.events.forEntity, {
      entity: "clients",
      entityId: clientA,
    });
    expect(history.map((event) => event._id)).toContain(localCableEventId);
    expect(history.some((event) => foreignLinkedEventIds.includes(event._id))).toBe(false);

    await expect(admin.mutation(api.clients.clearHistory, { id: clientA })).resolves.toEqual({
      removed: 2,
    });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(localClientEventId)).toBeNull();
      const localCableEvent = await ctx.db.get(localCableEventId);
      expect(localCableEvent).toMatchObject({ tenantId: tenantA });
      expect(localCableEvent).not.toHaveProperty("clientId");
      for (const id of foreignLinkedEventIds) {
        expect(await ctx.db.get(id)).toMatchObject({ tenantId: tenantB, clientId: clientA });
      }
    });
  });

  it("denies client history clearing to non-admin roles and cross-tenant targets", async () => {
    const {
      t,
      adminId,
      platformAdminId,
      operatorId,
      fieldId,
      collectorId,
      customerId,
      clientA,
      clientB,
      foreignEventId,
    } = await setup();

    await expect(t.mutation(api.clients.clearHistory, { id: clientA }))
      .rejects.toThrow(/Not authenticated/);
    for (const userId of [operatorId, fieldId, collectorId, customerId]) {
      await expect(t.withIdentity({ subject: userId }).mutation(api.clients.clearHistory, {
        id: clientA,
      })).rejects.toThrow(/Forbidden/);
    }
    await expect(t.withIdentity({ subject: platformAdminId }).mutation(api.clients.clearHistory, {
      id: clientB,
    })).resolves.toEqual({ removed: 0 });
    await expect(t.run((ctx) => ctx.db.get(foreignEventId))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(clientA))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(adminId))).resolves.not.toBeNull();
  });

  it("clears only tenant-owned cabinet and switch history when foreign rows reuse their IDs", async () => {
    const cabinetSetup = await setup();
    const foreignCabinetEventId = await cabinetSetup.t.run((ctx) => ctx.db.insert("events", {
      tenantId: cabinetSetup.tenantB,
      type: "cabinet.updated",
      entity: "cabinets",
      entityId: cabinetSetup.cabinetA,
      at: 99,
      summary: "Corrupt foreign cabinet event",
    }));
    await expect(cabinetSetup.t.withIdentity({ subject: cabinetSetup.adminId })
      .mutation(api.cabinets.clearHistory, { id: cabinetSetup.cabinetA }))
      .resolves.toEqual({ removed: 4 });
    await expect(cabinetSetup.t.run((ctx) => ctx.db.get(cabinetSetup.foreignEventId)))
      .resolves.not.toBeNull();
    await expect(cabinetSetup.t.run((ctx) => ctx.db.get(foreignCabinetEventId)))
      .resolves.toMatchObject({ tenantId: cabinetSetup.tenantB });

    const switchSetup = await setup();
    const foreignSwitchEventId = await switchSetup.t.run((ctx) => ctx.db.insert("events", {
      tenantId: switchSetup.tenantB,
      type: "switch.updated",
      entity: "switches",
      entityId: switchSetup.switchA,
      at: 99,
      summary: "Corrupt foreign switch event",
    }));
    await expect(switchSetup.t.withIdentity({ subject: switchSetup.adminId })
      .mutation(api.network.clearSwitchHistory, { id: switchSetup.switchA }))
      .resolves.toEqual({ removed: 1 });
    await expect(switchSetup.t.run((ctx) => ctx.db.get(foreignSwitchEventId)))
      .resolves.toMatchObject({ tenantId: switchSetup.tenantB });
  });

  it("allows field staff network history but denies client history to field staff and collectors", async () => {
    const { t, fieldId, collectorId, clientA, cabinetA, switchA, cableA } = await setup();
    const field = t.withIdentity({ subject: fieldId });
    const collector = t.withIdentity({ subject: collectorId });

    await expect(field.query(api.events.forEntity, { entity: "clients", entityId: clientA }))
      .rejects.toThrow(/Forbidden/);
    await expect(collector.query(api.events.forEntity, { entity: "clients", entityId: clientA }))
      .rejects.toThrow(/Forbidden/);
    const cabinetEvents = await field.query(api.events.forEntity, { entity: "cabinets", entityId: cabinetA });
    expect(cabinetEvents).toHaveLength(4);
    expect(cabinetEvents.find((event) => event.summary === "Foreign actor event")?.actorName).toBeNull();
    await expect(field.query(api.events.forEntity, { entity: "switches", entityId: switchA }))
      .resolves.toHaveLength(1);
    await expect(field.query(api.events.forEntity, { entity: "tvCables", entityId: cableA }))
      .resolves.toHaveLength(1);
    await expect(collector.query(api.events.forEntity, { entity: "cabinets", entityId: cabinetA }))
      .rejects.toThrow(/Forbidden/);
  });

  it("returns no history for foreign or nonexistent supported resources", async () => {
    const { t, adminId, cabinetB, clientB } = await setup();
    const admin = t.withIdentity({ subject: adminId });

    await expect(admin.query(api.events.forEntity, { entity: "cabinets", entityId: cabinetB }))
      .resolves.toEqual([]);
    await expect(admin.query(api.events.forEntity, { entity: "clients", entityId: clientB }))
      .resolves.toEqual([]);
    await expect(admin.query(api.events.forEntity, { entity: "switches", entityId: "switch_missing" }))
      .resolves.toEqual([]);
    await expect(admin.query(api.events.forEntity, { entity: "tvCables", entityId: "cable_missing" }))
      .resolves.toEqual([]);
  });
});
