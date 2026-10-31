// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup() {
  const t = convexTest(schema, modules);
  aggregate.register(t, "tvCableCounts");
  aggregate.register(t, "switchCounts");
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Tenant A",
      createdAt: 1,
    });
    const otherTenantId = await ctx.db.insert("tenants", {
      name: "Tenant B",
      createdAt: 1,
    });
    const adminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    const officeId = await ctx.db.insert("users", {
      role: "office_operator",
      tenantId,
    });
    const fieldId = await ctx.db.insert("users", {
      role: "field_operator",
      tenantId,
    });
    const collectorId = await ctx.db.insert("users", {
      role: "collector",
      tenantId,
    });
    const otherTenantAdminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId: otherTenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Client",
      address: "Address",
      code: "CL-1",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const oldTvCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "tv",
      name: "Old TV cabinet",
      code: "TV-OLD",
      location: "Site",
      status: "operational",
    });
    const newTvCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "tv",
      name: "New TV cabinet",
      code: "TV-NEW",
      location: "Site",
      status: "operational",
    });
    const oldElectricityCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "Old electricity cabinet",
      code: "EL-OLD",
      location: "Site",
      status: "operational",
    });
    const newElectricityCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "New electricity cabinet",
      code: "EL-NEW",
      location: "Site",
      status: "operational",
    });
    const cableId = await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: newTvCabinetId,
      clientId,
      code: "TVC-1",
      status: "active",
    });
    const switchId = await ctx.db.insert("switches", {
      tenantId,
      cabinetId: newElectricityCabinetId,
      clientId,
      code: "SW-1",
      cableCode: "WIRE-1",
      type: "10A",
      billingMode: "fixed",
      status: "active",
    });
    const otherClientId = await ctx.db.insert("clients", {
      tenantId: otherTenantId,
      name: "Other tenant client",
      address: "Other site",
      code: "CL-B-1",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const otherTvCabinetId = await ctx.db.insert("cabinets", {
      tenantId: otherTenantId,
      kind: "tv",
      name: "Other TV cabinet",
      code: "TV-B-1",
      location: "Other site",
      status: "operational",
    });
    const otherElectricityCabinetId = await ctx.db.insert("cabinets", {
      tenantId: otherTenantId,
      kind: "electricity",
      name: "Other electricity cabinet",
      code: "EL-B-1",
      location: "Other site",
      status: "operational",
    });
    const otherCableId = await ctx.db.insert("tvCables", {
      tenantId: otherTenantId,
      cabinetId: otherTvCabinetId,
      clientId: otherClientId,
      code: "TVC-B-1",
      status: "active",
    });
    const otherSwitchId = await ctx.db.insert("switches", {
      tenantId: otherTenantId,
      cabinetId: otherElectricityCabinetId,
      clientId: otherClientId,
      code: "SW-B-1",
      cableCode: "WIRE-B-1",
      type: "10A",
      billingMode: "fixed",
      status: "active",
    });
    return {
      tenantId,
      otherTenantId,
      adminId,
      clientId,
      officeId,
      fieldId,
      collectorId,
      otherTenantAdminId,
      oldTvCabinetId,
      newTvCabinetId,
      oldElectricityCabinetId,
      newElectricityCabinetId,
      cableId,
      switchId,
      otherClientId,
      otherTvCabinetId,
      otherElectricityCabinetId,
      otherCableId,
      otherSwitchId,
    };
  });
  return { t, ...ids };
}

describe("network asset mapping compare-and-set", () => {
  it("rejects stale cable and switch mapping requests without changing records or history", async () => {
    const {
      t,
      adminId,
      oldTvCabinetId,
      newTvCabinetId,
      oldElectricityCabinetId,
      newElectricityCabinetId,
      cableId,
      switchId,
      tenantId,
    } = await setup();
    const admin = t.withIdentity({ subject: adminId });

    await expect(admin.mutation(api.network.updateTvCable, {
      id: cableId,
      cabinetId: oldTvCabinetId,
      expectedCabinetId: oldTvCabinetId,
    })).rejects.toThrow(/moved by another operator/);
    await expect(admin.mutation(api.network.updateSwitch, {
      id: switchId,
      cabinetId: oldElectricityCabinetId,
      expectedCabinetId: oldElectricityCabinetId,
    })).rejects.toThrow(/moved by another operator/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(cableId)).toMatchObject({ cabinetId: newTvCabinetId });
      expect(await ctx.db.get(switchId)).toMatchObject({ cabinetId: newElectricityCabinetId });
      expect(await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).collect()).toEqual([]);
    });
  });

  it("allows transfers when the expected source cabinet still matches", async () => {
    const {
      t,
      adminId,
      oldTvCabinetId,
      newTvCabinetId,
      oldElectricityCabinetId,
      newElectricityCabinetId,
      cableId,
      switchId,
    } = await setup();
    const admin = t.withIdentity({ subject: adminId });

    await admin.mutation(api.network.updateTvCable, {
      id: cableId,
      cabinetId: oldTvCabinetId,
      expectedCabinetId: newTvCabinetId,
    });
    await admin.mutation(api.network.updateSwitch, {
      id: switchId,
      cabinetId: oldElectricityCabinetId,
      expectedCabinetId: newElectricityCabinetId,
    });

    await t.run(async (ctx) => {
      expect(await ctx.db.get(cableId)).toMatchObject({ cabinetId: oldTvCabinetId });
      expect(await ctx.db.get(switchId)).toMatchObject({ cabinetId: oldElectricityCabinetId });
    });
  });

  it("allows office operators but denies field operators and collectors from asset writes", async () => {
    const { t, officeId, fieldId, collectorId, oldTvCabinetId, newTvCabinetId,
      oldElectricityCabinetId, newElectricityCabinetId, cableId, switchId, tenantId } = await setup();
    const office = t.withIdentity({ subject: officeId });
    const field = t.withIdentity({ subject: fieldId });
    const collector = t.withIdentity({ subject: collectorId });

    await office.mutation(api.network.updateTvCable, {
      id: cableId,
      cabinetId: oldTvCabinetId,
      expectedCabinetId: newTvCabinetId,
    });
    await office.mutation(api.network.updateSwitch, {
      id: switchId,
      cabinetId: oldElectricityCabinetId,
      expectedCabinetId: newElectricityCabinetId,
    });

    for (const caller of [field, collector]) {
      await expect(caller.mutation(api.network.updateTvCable, {
        id: cableId,
        waived: true,
      })).rejects.toThrow(/Forbidden/);
      await expect(caller.mutation(api.network.updateSwitch, {
        id: switchId,
        waived: true,
      })).rejects.toThrow(/Forbidden/);
    }

    await expect(t.mutation(api.network.updateTvCable, {
      id: cableId,
      waived: true,
    })).rejects.toThrow(/Not authenticated/);

    await t.run(async (ctx) => {
      const cable = await ctx.db.get(cableId);
      const sw = await ctx.db.get(switchId);
      expect(cable).toMatchObject({ cabinetId: oldTvCabinetId });
      expect(sw).toMatchObject({ cabinetId: oldElectricityCabinetId });
      expect(cable?.waived ?? false).toBe(false);
      expect(sw?.waived ?? false).toBe(false);
      expect(await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).collect())
        .toHaveLength(6);
    });
  });

  it("rejects foreign asset, client, and cabinet IDs without changing either tenant", async () => {
    const {
      t,
      adminId,
      otherTenantAdminId,
      cableId,
      switchId,
      otherCableId,
      otherSwitchId,
      otherClientId,
      clientId,
      otherTvCabinetId,
      otherElectricityCabinetId,
      newTvCabinetId,
      newElectricityCabinetId,
      tenantId,
      otherTenantId,
    } = await setup();
    const adminA = t.withIdentity({ subject: adminId });
    const adminB = t.withIdentity({ subject: otherTenantAdminId });

    await expect(adminA.mutation(api.network.updateTvCable, {
      id: otherCableId,
      waived: true,
    })).rejects.toThrow(/Forbidden/);
    await expect(adminA.mutation(api.network.updateSwitch, {
      id: otherSwitchId,
      waived: true,
    })).rejects.toThrow(/Forbidden/);
    await expect(adminB.mutation(api.network.updateTvCable, {
      id: cableId,
      waived: true,
    })).rejects.toThrow(/Forbidden/);
    await expect(adminB.mutation(api.network.updateSwitch, {
      id: switchId,
      waived: true,
    })).rejects.toThrow(/Forbidden/);

    await expect(adminA.mutation(api.network.updateTvCable, {
      id: cableId,
      clientId: otherClientId,
    })).rejects.toThrow(/Client not found in your tenant/);
    await expect(adminA.mutation(api.network.updateTvCable, {
      id: cableId,
      cabinetId: otherTvCabinetId,
    })).rejects.toThrow(/Cabinet not found in your tenant/);
    await expect(adminA.mutation(api.network.updateSwitch, {
      id: switchId,
      clientId: otherClientId,
    })).rejects.toThrow(/Client not found in your tenant/);
    await expect(adminA.mutation(api.network.updateSwitch, {
      id: switchId,
      cabinetId: otherElectricityCabinetId,
    })).rejects.toThrow(/Cabinet not found in your tenant/);
    await expect(adminA.mutation(api.network.updateSwitch, {
      id: switchId,
      cabinetId: newTvCabinetId,
    })).rejects.toThrow(/Switch must attach to an electricity cabinet/);
    await expect(adminA.mutation(api.network.updateTvCable, {
      id: cableId,
      cabinetId: newElectricityCabinetId,
    })).rejects.toThrow(/Cable must attach to a TV cabinet/);

    await t.run(async (ctx) => {
      expect(await ctx.db.get(cableId)).toMatchObject({ clientId, cabinetId: newTvCabinetId });
      expect(await ctx.db.get(switchId)).toMatchObject({ clientId, cabinetId: newElectricityCabinetId });
      const otherCable = await ctx.db.get(otherCableId);
      const otherSwitch = await ctx.db.get(otherSwitchId);
      expect(otherCable).toMatchObject({ cabinetId: otherTvCabinetId });
      expect(otherSwitch).toMatchObject({ cabinetId: otherElectricityCabinetId });
      expect(otherCable?.waived ?? false).toBe(false);
      expect(otherSwitch?.waived ?? false).toBe(false);
      expect(await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId)).collect()).toEqual([]);
      expect(await ctx.db.query("events").withIndex("by_tenant_recent", (q) => q.eq("tenantId", otherTenantId)).collect()).toEqual([]);
    });
  });
});
