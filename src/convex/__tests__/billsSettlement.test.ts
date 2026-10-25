import { describe, expect, it } from "vitest";
import { settlePrevious } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { billId: string }) => Promise<{
    settled: Array<{ billId: string }>;
    count: number;
  }>;
};

function fixture() {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role: "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a", balanceDue: 3500 }],
    bills: [
      {
        _id: "bill-jan", tenantId: "tenant-a", clientId: "client-a", year: 2025,
        month: 1, currency: "USD", total: 1000, status: "open", lines: [],
      },
      {
        _id: "bill-mar", tenantId: "tenant-a", clientId: "client-a", year: 2025,
        month: 3, currency: "USD", total: 2000, status: "open", lines: [],
      },
      {
        _id: "bill-apr", tenantId: "tenant-a", clientId: "client-a", year: 2025,
        month: 4, currency: "USD", total: 500, status: "open", lines: [],
      },
    ],
    payments: [
      {
        _id: "pending-apr", tenantId: "tenant-a", billId: "bill-apr",
        clientId: "client-a", amount: 100, currency: "USD", status: "pending",
      },
    ],
    events: [],
  };

  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    runMutation: async () => undefined,
    db: {
      get: async (tableOrId: string, maybeId?: string) =>
        Object.values(tables).flat().find((row) => row._id === (maybeId ?? tableOrId)) ?? null,
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => rows,
          take: async (count: number) => rows.slice(0, count),
        };
        return cursor;
      },
      patch: async (tableOrId: string, idOrPatch: string | Record<string, unknown>, maybePatch?: Record<string, unknown>) => {
        const id = typeof idOrPatch === "string" ? idOrPatch : tableOrId;
        const patch = typeof idOrPatch === "string" ? maybePatch! : idOrPatch;
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error("not found");
        Object.assign(row, patch);
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
    },
  };
  return { ctx, tables };
}

describe("office bill settlement period scope", () => {
  it("does not let a future bill's pending collection block an earlier settlement", async () => {
    const { ctx, tables } = fixture();
    const handler = settlePrevious as unknown as Handler;

    const result = await handler._handler(ctx, { billId: "bill-mar" });

    expect(result.count).toBe(2);
    expect(result.settled.map((bill) => bill.billId)).toEqual(["bill-jan", "bill-mar"]);
    expect(tables.bills.find((bill) => bill._id === "bill-apr")?.status).toBe("open");
    expect(tables.payments.find((payment) => payment._id === "pending-apr")?.status).toBe("pending");
    expect(tables.clients[0].balanceDue).toBe(500);
    expect(tables.events.filter((event) => event.type === "bill.settled")).toHaveLength(2);
    expect(tables.events.filter((event) => event.type === "bill.settled").every((event) => event.actorId === "admin")).toBe(true);
  });

  it("fails closed on malformed historical collections before creating settlement entries", async () => {
    const { ctx, tables } = fixture();
    tables.payments.push({
      _id: "bad-payment", tenantId: "tenant-a", billId: "bill-jan",
      clientId: "client-a", amount: 10.5, currency: "USD", status: "approved",
    });
    const handler = settlePrevious as unknown as Handler;

    await expect(handler._handler(ctx, { billId: "bill-mar" }))
      .rejects.toThrow(/financial amount is inconsistent/);
    expect(tables.bills.every((bill) => bill.status === "open")).toBe(true);
    expect(tables.payments).toHaveLength(2);
    expect(tables.events).toHaveLength(0);
  });

  it("rejects a client bill history above the safe settlement cap before writing", async () => {
    const { ctx, tables } = fixture();
    for (let index = 0; index < 998; index++) {
      tables.bills.push({
        _id: `old-bill-${index}`, tenantId: "tenant-a", clientId: "client-a", year: 2020,
        month: 1, currency: "USD", total: 100, status: "open", lines: [],
      });
    }

    await expect((settlePrevious as unknown as Handler)._handler(ctx, { billId: "bill-mar" }))
      .rejects.toThrow(/bill history exceeds the safe one-operation limit/);
    expect(tables.bills.filter((bill) => bill.status === "paid")).toHaveLength(0);
    expect(tables.payments).toHaveLength(1);
    expect(tables.events).toHaveLength(0);
  });

  it("rejects oversized bill/payment history before inserting any settlement", async () => {
    const { ctx, tables } = fixture();
    tables.payments.push(...Array.from({ length: 7_998 }, (_, index) => ({
      _id: `old-payment-${index}`, tenantId: "tenant-a", billId: "bill-jan",
      clientId: "client-a", amount: 1, currency: "USD", status: "approved",
    })));

    await expect((settlePrevious as unknown as Handler)._handler(ctx, { billId: "bill-mar" }))
      .rejects.toThrow(/safe office settlement read budget/);
    expect(tables.bills.filter((bill) => bill.status === "paid")).toHaveLength(0);
    expect(tables.payments).toHaveLength(7_999);
    expect(tables.events).toHaveLength(0);
  });
});
