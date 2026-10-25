import { describe, expect, it, vi } from "vitest";
import { list as listCabinets, detail as cabinetDetail } from "../cabinets";
import { listSwitches, listTvCables, getSwitch, getTvCable, mappingCandidates } from "../network";
import { convexTest } from "convex-test";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role: string, resources: Record<string, unknown>[] = []) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tenants = [{ _id: "tenant-a", archived: false }];
  const get = vi.fn(async (id: string) =>
    [...users, ...tenants, ...resources].find((row) => row._id === id) ?? null,
  );
  const cursor = {
    withIndex: (_name: string, select: (q: unknown) => unknown) => {
      const q = { eq: () => q, gte: () => q, lt: () => q };
      select(q);
      return cursor;
    },
    collect: async () => [],
    take: async () => [],
    first: async () => null,
    unique: async () => null,
  };
  const query = vi.fn(() => cursor);
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      query,
      normalizeId: () => null,
    },
  };
  return { ctx, get, query };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) {
  return (fn as Handler)._handler(ctx, args);
}

describe("network read authorization", () => {
  it("limits switch and cable detail routes to the active tenant", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 1 });
      const userA = await ctx.db.insert("users", { tenantId: tenantA, role: "tenant_admin" });
      const cabinetA = await ctx.db.insert("cabinets", {
        tenantId: tenantA, kind: "electricity", name: "Cabinet A", code: "A-1", location: "Site A", status: "operational",
      });
      const cabinetB = await ctx.db.insert("cabinets", {
        tenantId: tenantB, kind: "electricity", name: "Cabinet B", code: "B-1", location: "Site B", status: "operational",
      });
      const clientA = await ctx.db.insert("clients", {
        tenantId: tenantA, name: "Client A", address: "Site A", code: "A-CL-1", status: "active", balanceDue: 0, createdAt: 1,
      });
      const clientB = await ctx.db.insert("clients", {
        tenantId: tenantB, name: "Client B", address: "Site B", code: "B-CL-1", status: "active", balanceDue: 0, createdAt: 1,
      });
      const switchA = await ctx.db.insert("switches", {
        tenantId: tenantA, cabinetId: cabinetA, clientId: clientA, code: "A-S-1", cableCode: "A-P-1", type: "Legacy", billingMode: "fixed", status: "active", waived: false,
      });
      const switchB = await ctx.db.insert("switches", {
        tenantId: tenantB, cabinetId: cabinetB, clientId: clientB, code: "B-S-1", cableCode: "B-P-1", type: "Legacy", billingMode: "fixed", status: "active", waived: false,
      });
      const cableA = await ctx.db.insert("tvCables", {
        tenantId: tenantA, cabinetId: cabinetA, clientId: clientA, code: "A-C-1", status: "active", waived: false,
      });
      const cableB = await ctx.db.insert("tvCables", {
        tenantId: tenantB, cabinetId: cabinetB, clientId: clientB, code: "B-C-1", status: "active", waived: false,
      });
      return { userA, switchA, switchB, cableA, cableB };
    });

    const tenantAdmin = t.withIdentity({ subject: ids.userA });
    await expect(tenantAdmin.query(api.network.getSwitch, { id: ids.switchA })).resolves.toMatchObject({
      _id: ids.switchA,
      cabinetCode: "A-1",
      clientName: "Client A",
    });
    await expect(tenantAdmin.query(api.network.getTvCable, { id: ids.cableA })).resolves.toMatchObject({
      _id: ids.cableA,
      cabinetCode: "A-1",
      clientName: "Client A",
    });
    await expect(tenantAdmin.query(api.network.getSwitch, { id: ids.switchB })).resolves.toBeNull();
    await expect(tenantAdmin.query(api.network.getTvCable, { id: ids.cableB })).resolves.toBeNull();
    await expect(tenantAdmin.query(api.network.getSwitch, { id: "not-a-switch-id" })).resolves.toBeNull();
    await expect(tenantAdmin.query(api.network.getTvCable, { id: "not-a-cable-id" })).resolves.toBeNull();
  });

  it("blocks waiver changes on assets assigned to archived clients", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { tenantId, role: "tenant_admin" });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "TV", code: "TV-1", location: "Site", status: "operational",
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId, name: "Archived", address: "Site", code: "CL-1", status: "archived", balanceDue: 0, createdAt: 1,
      });
      const cableId = await ctx.db.insert("tvCables", {
        tenantId, cabinetId, clientId, code: "C-1", status: "active", waived: false,
      });
      const electricityCabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "electricity", name: "Electricity", code: "EL-1", location: "Site", status: "operational",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId, cabinetId: electricityCabinetId, clientId, code: "S-1", cableCode: "P-1",
        type: "Legacy", billingMode: "fixed", status: "active", waived: false,
      });
      return { adminId, clientId, cableId, switchId };
    });
    const admin = t.withIdentity({ subject: ids.adminId });
    await expect(admin.mutation(api.network.updateTvCable, { id: ids.cableId, waived: true }))
      .rejects.toThrow(/archived clients/i);
    await expect(admin.mutation(api.network.updateSwitch, { id: ids.switchId, waived: true }))
      .rejects.toThrow(/archived clients/i);
    await expect(admin.mutation(api.clients.update, { id: ids.clientId, waived: true }))
      .rejects.toThrow(/archived clients/i);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.cableId))?.waived).toBe(false);
      expect((await ctx.db.get(ids.switchId))?.waived).toBe(false);
    });
  });
  it.each([
    ["cabinets.list", listCabinets, {}],
    ["cabinets.detail", cabinetDetail, { id: "cabinet-a" }],
    ["network.listTvCables", listTvCables, {}],
    ["network.listSwitches", listSwitches, {}],
    ["network.getSwitch", getSwitch, { id: "switch-a" }],
    ["network.getTvCable", getTvCable, { id: "cable-a" }],
    ["network.mappingCandidates", mappingCandidates, { kind: "switch", cabinetId: "cabinet-a" }],
  ])("denies collectors from %s", async (_name, fn, args) => {
    const { ctx, query } = fixture("collector");
    await expect(invoke(fn, ctx, args)).rejects.toThrow(/Forbidden/);
    expect(query).not.toHaveBeenCalled();
  });

  it.each(["field_operator", "office_operator", "tenant_admin"])(
    "allows routed network reads for %s",
    async (role) => {
      const { ctx, query } = fixture(role);
      await expect(invoke(listCabinets, ctx)).resolves.toEqual([]);
      expect(query).toHaveBeenCalledWith("cabinets");
    },
  );

  it("denies field operators and customers from asset-mapping candidate searches before source scans", async () => {
    for (const role of ["field_operator", "customer"]) {
      const { ctx, query } = fixture(role, [
        { _id: "cabinet-a", tenantId: "tenant-a", kind: "electricity" },
      ]);
      if (role === "customer") {
        await expect(invoke(mappingCandidates, ctx, { kind: "switch", cabinetId: "cabinet-a" })).resolves.toEqual([]);
      } else {
        await expect(invoke(mappingCandidates, ctx, { kind: "switch", cabinetId: "cabinet-a" })).rejects.toThrow(/Forbidden/);
      }
      expect(query).not.toHaveBeenCalled();
    }
  });

  it.each(["office_operator", "tenant_admin", "platform_admin"])(
    "allows %s to search only after validating a same-tenant destination", async (role) => {
      const { ctx, query } = fixture(role, [
        { _id: "cabinet-a", tenantId: "tenant-a", kind: "electricity" },
      ]);
      await expect(invoke(mappingCandidates, ctx, { kind: "switch", cabinetId: "cabinet-a" })).resolves.toEqual([]);
      expect(query).toHaveBeenCalledWith("switches");
    },
  );

  it("does not scan candidate assets for a foreign-tenant destination", async () => {
    const { ctx, query } = fixture("tenant_admin", [
      { _id: "cabinet-b", tenantId: "tenant-b", kind: "electricity" },
    ]);
    await expect(invoke(mappingCandidates, ctx, { kind: "switch", cabinetId: "cabinet-b" })).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});
