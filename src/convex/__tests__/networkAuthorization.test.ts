import { describe, expect, it, vi } from "vitest";
import { list as listCabinets, detail as cabinetDetail } from "../cabinets";
import { listSwitches, listTvCables, getSwitch, mappingCandidates } from "../network";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role: string) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tenants = [{ _id: "tenant-a", archived: false }];
  const get = vi.fn(async (id: string) =>
    [...users, ...tenants].find((row) => row._id === id) ?? null,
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
  it.each([
    ["cabinets.list", listCabinets, {}],
    ["cabinets.detail", cabinetDetail, { id: "cabinet-a" }],
    ["network.listTvCables", listTvCables, {}],
    ["network.listSwitches", listSwitches, {}],
    ["network.getSwitch", getSwitch, { id: "switch-a" }],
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
});
