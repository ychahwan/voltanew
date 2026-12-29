import { describe, expect, it } from "vitest";
import { generateForPeriod } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { year: number; month: number; clientIds?: string[] }) => Promise<unknown>;
};

function fixture(role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    settings: [{
      _id: "settings-a",
      tenantId: "tenant-a",
      defaultCablePrice: 500,
      currency: "USD",
      usdToLbpRate: 89_700,
      switchFixedCost: 0,
      switchTypes: [],
      vatEnabled: false,
      billDueDays: 20,
    }],
    clients: [{
      _id: "client-a",
      tenantId: "tenant-a",
      code: "CL-001",
      name: "Ada",
      status: "active",
      waived: false,
      balanceDue: 0,
    }],
    tvCables: [{
      _id: "cable-a",
      tenantId: "tenant-a",
      clientId: "client-a",
      code: "TVC-001",
      status: "active",
    }],
    switches: [],
    readings: [],
    bills: [],
    counters: [],
    events: [],
  };

  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    runQuery: async () => ({ sum: 0 }),
    runMutation: async () => undefined,
    db: {
      system: {},
      vars: {},
      get: async (tableOrId: string, maybeId?: string) =>
        Object.values(tables).flat().find((row) => row._id === (maybeId ?? tableOrId)) ?? null,
      normalizeId: (table: string, id: string) => tables[table]?.some((row) => row._id === id) ? id : null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
          order: (direction: string) => {
            if (direction !== "desc") throw new Error("Expected descending bill number lookup");
            selected.sort((a, b) => Number(b.number ?? -1) - Number(a.number ?? -1));
            return cursor;
          },
          first: async () => selected[0] ?? null,
          take: async (count: number) => selected.slice(0, count),
          unique: async () => {
            if (selected.length > 1) throw new Error("Expected unique row");
            return selected[0] ?? null;
          },
        };
        return cursor;
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length + 1}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
      patch: async (
        tableOrId: string,
        idOrValue: string | Record<string, unknown>,
        maybeValue?: Record<string, unknown>,
      ) => {
        const id = typeof idOrValue === "string" ? idOrValue : tableOrId;
        const value = maybeValue ?? idOrValue as Record<string, unknown>;
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error(`Missing row ${id}`);
        Object.assign(row, value);
      },
    },
  };
  return { ctx, tables };
}

const invoke = (ctx: unknown, year: number, month: number, clientIds = ["client-a"]) =>
  (generateForPeriod as unknown as Handler)._handler(ctx, { year, month, clientIds });

describe("bill generation idempotency", () => {
  it("does not issue a second non-void bill or increment the client balance when retried", async () => {
    const { ctx, tables } = fixture();

    await expect(invoke(ctx, 2026, 9, ["client-a", "client-a"]))
      .resolves.toEqual({ created: 1, skipped: 0 });
    await expect(invoke(ctx, 2026, 9)).resolves.toEqual({ created: 0, skipped: 1 });

    expect(tables.bills).toHaveLength(1);
    expect(tables.bills[0]).toMatchObject({
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 9,
      currency: "LBP",
      total: 44_850_000,
      status: "open",
    });
    expect(tables.clients[0]?.balanceDue).toBe(44_850_000);
    expect(tables.events.filter((event) => event.type === "bill.created")).toHaveLength(1);
    expect(tables.events.find((event) => event.type === "bill.created")?.actorId).toBe("admin");
  });

  it("generates only for the explicit client subset instead of scanning the tenant", async () => {
    const { ctx, tables } = fixture();
    tables.clients.push({
      _id: "client-b",
      tenantId: "tenant-a",
      code: "CL-002",
      name: "Grace",
      status: "active",
      waived: false,
      balanceDue: 0,
    });
    tables.tvCables.push({
      _id: "cable-b",
      tenantId: "tenant-a",
      clientId: "client-b",
      code: "TVC-002",
      status: "active",
    });

    await expect(invoke(ctx, 2026, 9, ["client-a"])).resolves.toEqual({ created: 1, skipped: 0 });

    expect(tables.bills.map((bill) => bill.clientId)).toEqual(["client-a"]);
    expect(tables.clients.find((client) => client._id === "client-b")?.balanceDue).toBe(0);
  });

  it("bills the period reading at the configured kWh rate and updates the cached balance once", async () => {
    const { ctx, tables } = fixture();
    tables.settings[0].kwhRate = 2;
    tables.settings[0].vatEnabled = true;
    tables.settings[0].vatRatePercent = 10;
    tables.tvCables = [];
    tables.switches.push({
      _id: "switch-a",
      tenantId: "tenant-a",
      clientId: "client-a",
      cabinetId: "cabinet-a",
      code: "SW-001",
      type: "10A",
      status: "active",
      billingMode: "consumption",
      priceMode: "official",
    });
    tables.readings.push({
      _id: "reading-a",
      tenantId: "tenant-a",
      clientId: "client-a",
      switchId: "switch-a",
      year: 2026,
      month: 9,
      prevValue: 1000,
      currValue: 1125,
      kwh: 125,
    });

    await expect(invoke(ctx, 2026, 9)).resolves.toEqual({ created: 1, skipped: 0 });
    expect(tables.bills[0]).toMatchObject({ total: 275, kwh: 125 });
    expect(tables.bills[0]?.lines).toContainEqual(expect.objectContaining({
      key: "sw:SW-001:kwh",
      quantity: 125,
      unitPrice: 2,
      amount: 250,
    }));
    expect(tables.clients[0]?.balanceDue).toBe(275);

    await expect(invoke(ctx, 2026, 9)).resolves.toEqual({ created: 0, skipped: 1 });
    expect(tables.bills).toHaveLength(1);
    expect(tables.clients[0]?.balanceDue).toBe(275);
  });

  it("rejects an oversized public batch before generating any bills", async () => {
    const { ctx, tables } = fixture();
    await expect(invoke(ctx, 2026, 9, Array.from({ length: 11 }, () => "client-a")))
      .rejects.toThrow(/at most 10 clients/);
    expect(tables.bills).toHaveLength(0);
    expect(tables.clients[0]?.balanceDue).toBe(0);
  });

  it("rejects a non-calendar billing period before writing a bill", async () => {
    const { ctx, tables } = fixture();
    await expect(invoke(ctx, 0, 9)).rejects.toThrow(/Invalid billing period/);
    await expect(invoke(ctx, 2026.5, 9)).rejects.toThrow(/Invalid billing period/);
    await expect(invoke(ctx, 2026, 13)).rejects.toThrow(/Invalid billing period/);
    expect(tables.bills).toHaveLength(0);
  });

  it("denies bill generation to an office operator before reading or writing bills", async () => {
    const { ctx, tables } = fixture("office_operator");
    await expect(invoke(ctx, 2026, 9)).rejects.toThrow(/Forbidden/);
    expect(tables.bills).toHaveLength(0);
    expect(tables.clients[0]?.balanceDue).toBe(0);
  });
});
