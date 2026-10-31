import { describe, expect, it, vi } from "vitest";
import { balance, detail, get, myProfile } from "../clients";
import { listTvCables, listSwitches } from "../network";
import { listByClient } from "../readings";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(clientTenant: string, relatedTenant = clientTenant, role = "customer", linkedUserTenant?: string) {
  const user = { _id: "user-a", role, tenantId: "tenant-a" };
  const client = {
    _id: "client-a",
    tenantId: clientTenant,
    userId: linkedUserTenant ? "user-b" : user._id,
    name: "Customer A",
    code: "C-001",
    status: "active",
    balanceDue: 0,
  };
  const related: Record<string, Record<string, unknown>[]> = {
    tvCables: [{ _id: "cable-a", tenantId: relatedTenant, clientId: client._id, cabinetId: "cabinet-a", code: "TV-1", status: "active" }],
    switches: [{ _id: "switch-a", tenantId: relatedTenant, clientId: client._id, cabinetId: "cabinet-a", code: "SW-1", status: "active" }],
    readings: [{ _id: "reading-a", tenantId: relatedTenant, clientId: client._id, switchId: "switch-a", year: 2026, month: 1, prevValue: 0, currValue: 5, kwh: 5 }],
    bills: relatedTenant !== clientTenant
      ? [{ _id: "bill-a", tenantId: relatedTenant, clientId: client._id, year: 2026, month: 1, total: 500, status: "open" }]
      : [],
    payments: relatedTenant !== clientTenant
      ? [{ _id: "payment-a", tenantId: relatedTenant, clientId: client._id, billId: "bill-a", amount: 100, status: "approved", createdAt: 1 }]
      : [],
  };
  const getRecord = vi.fn(async (id: string) => {
    if (id === user._id) return user;
    if (id === "user-b") return { _id: "user-b", tenantId: linkedUserTenant, name: "Foreign User", phone: "+10000000000" };
    if (id === "tenant-a") return { _id: "tenant-a", archived: false };
    if (id === "cabinet-a") return { _id: "cabinet-a", tenantId: "tenant-a", kind: "tv" };
    if (id === client._id) return client;
    return null;
  });
  const query = vi.fn((table: string) => {
    let filters: Record<string, unknown> = {};
    const cursor = {
      withIndex: (_index: string, select?: (q: unknown) => unknown) => {
        filters = {};
        const q = {
          eq: (field: string, value: unknown) => {
            filters[field] = value;
            return q;
          },
        };
        select?.(q);
        return cursor;
      },
      order: () => cursor,
      first: async () => table === "clients" ? client : null,
      collect: async () => related[table] ?? [],
      take: async (limit: number) => {
        if (table === "clients") {
          return client.tenantId === filters.tenantId && client.userId === filters.userId
            ? [client].slice(0, limit)
            : [];
        }
        return (related[table] ?? []).slice(0, limit);
      },
    };
    return cursor;
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: user._id }) },
    db: {
      get: getRecord,
      normalizeId: (table: string, id: string) => table === "clients" && id === client._id ? id : null,
      query,
    },
  };
  return { ctx, query };
}

const invoke = (handler: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (handler as Handler)._handler(ctx, args);

describe("customer client reads enforce the active tenant", () => {
  it("does not expose a legacy cross-tenant client or its related data", async () => {
    const { ctx, query } = fixture("tenant-b");

    await expect(invoke(get, ctx, { id: "client-a" })).resolves.toBeNull();
    await expect(invoke(balance, ctx, { clientId: "client-a" })).resolves.toBeNull();
    await expect(invoke(detail, ctx, { id: "client-a" })).resolves.toBeNull();
    await expect(invoke(myProfile, ctx, {})).resolves.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith("clients");
  });

  it("keeps linked same-tenant customer reads available", async () => {
    const { ctx } = fixture("tenant-a");

    const client = await invoke(get, ctx, { id: "client-a" });
    expect(client).toEqual(
      expect.objectContaining({ _id: "client-a" }),
    );
    expect(client).not.toHaveProperty("balanceDue");
    await expect(invoke(detail, ctx, { id: "client-a" })).resolves.toEqual(
      expect.objectContaining({ client: expect.objectContaining({ _id: "client-a" }) }),
    );
    await expect(invoke(myProfile, ctx, {})).resolves.toEqual(
      expect.objectContaining({ client: expect.objectContaining({ _id: "client-a" }) }),
    );
  });

  it("does not expose the currencyless cached balance through staff get reads", async () => {
    const { ctx } = fixture("tenant-a", "tenant-a", "tenant_admin");

    const client = await invoke(get, ctx, { id: "client-a" });
    expect(client).toEqual(expect.objectContaining({ _id: "client-a" }));
    expect(client).not.toHaveProperty("balanceDue");
  });

  it("does not expose a foreign linked client's readings or network assets", async () => {
    const { ctx, query } = fixture("tenant-b");

    await expect(invoke(listByClient, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listTvCables, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listSwitches, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps same-tenant customer readings and network assets available", async () => {
    const { ctx } = fixture("tenant-a");

    await expect(invoke(listByClient, ctx, { clientId: "client-a" })).resolves.toEqual([
      expect.objectContaining({ _id: "reading-a" }),
    ]);
    await expect(invoke(listTvCables, ctx, { clientId: "client-a" })).resolves.toEqual([
      expect.objectContaining({ _id: "cable-a" }),
    ]);
    await expect(invoke(listSwitches, ctx, { clientId: "client-a" })).resolves.toEqual([
      expect.objectContaining({ _id: "switch-a" }),
    ]);
  });

  it("redacts foreign-tenant rows attached to a valid linked client", async () => {
    const { ctx } = fixture("tenant-a", "tenant-b");

    await expect(invoke(listByClient, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listTvCables, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listSwitches, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(detail, ctx, { id: "client-a" })).resolves.toEqual(
      expect.objectContaining({ cables: [], switches: [], counts: { cables: 0, switches: 0 } }),
    );
    await expect(invoke(myProfile, ctx, {})).resolves.toEqual(
      expect.objectContaining({ unavailable: true, client: expect.objectContaining({ _id: "client-a" }) }),
    );
  });

  it("redacts foreign-tenant network rows in staff client and cabinet filters", async () => {
    const { ctx } = fixture("tenant-a", "tenant-b", "tenant_admin");

    await expect(invoke(listTvCables, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listSwitches, ctx, { clientId: "client-a" })).resolves.toEqual([]);
    await expect(invoke(listTvCables, ctx, { cabinetId: "cabinet-a" })).resolves.toEqual([]);
    await expect(invoke(listSwitches, ctx, { cabinetId: "cabinet-a" })).resolves.toEqual([]);
  });

  it("does not expose a foreign linked user in staff client detail", async () => {
    const { ctx } = fixture("tenant-a", "tenant-a", "tenant_admin", "tenant-b");

    await expect(invoke(detail, ctx, { id: "client-a" })).resolves.toEqual(
      expect.objectContaining({ linkedUser: null }),
    );
  });
});
