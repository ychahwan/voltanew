import { describe, expect, it } from "vitest";
import { balancesForPage, list } from "../clients";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(options?: {
  role?: string;
  clients?: Row[];
  bills?: Row[];
  payments?: Row[];
}) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: options?.role ?? "office_operator", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: options?.clients ?? [
      { _id: "client-a", tenantId: "tenant-a", code: "CL-001", name: "Ada", address: "Beirut", status: "active", balanceDue: 9_999 },
      { _id: "client-b", tenantId: "tenant-a", code: "CL-002", name: "Grace", address: "Beirut", status: "active", balanceDue: 8_888 },
      { _id: "client-foreign", tenantId: "tenant-b", code: "CL-003", name: "Foreign", address: "Elsewhere", status: "active", balanceDue: 7_777 },
    ],
    bills: options?.bills ?? [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", status: "open", currency: "USD", total: 1_000 },
      { _id: "bill-b", tenantId: "tenant-a", clientId: "client-b", status: "open", currency: "USD", total: 300 },
      { _id: "bill-foreign", tenantId: "tenant-b", clientId: "client-foreign", status: "open", currency: "USD", total: 500 },
    ],
    payments: options?.payments ?? [
      { _id: "payment-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a", status: "approved", currency: "USD", amount: 250 },
    ],
    tvCables: [],
    cabinets: [],
  };
  const historyReads = { count: 0 };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, build: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            build({
              eq: (field, value) => {
                selected = selected.filter((row) => row[field] === value);
                return undefined;
              },
            });
            return cursor;
          },
          collect: async () => selected,
          take: async (count: number) => {
            const rows = selected.slice(0, count);
            if (table === "bills" || table === "payments") historyReads.count += rows.length;
            return rows;
          },
          first: async () => selected[0] ?? null,
        };
        return cursor;
      },
    },
  };
  return { ctx, tables, historyReads };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as Handler)._handler(ctx, args);
}

describe("client directory balance integrity", () => {
  it("returns current balances by bill currency, not cached fields", async () => {
    const { ctx } = fixture();
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a", "client-b"] })).resolves.toEqual([
      { clientId: "client-a", byCurrency: [{ currency: "USD", amount: 750 }] },
      { clientId: "client-b", byCurrency: [{ currency: "USD", amount: 300 }] },
    ]);
  });

  it("returns no amount for a foreign-tenant client", async () => {
    const { ctx } = fixture();
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-foreign"] })).resolves.toEqual([
      { clientId: "client-foreign", byCurrency: null },
    ]);
  });

  it("does not combine USD and LBP balances in one scalar", async () => {
    const { ctx } = fixture({
      bills: [
        { _id: "bill-usd", tenantId: "tenant-a", clientId: "client-a", status: "open", currency: "USD", total: 1_000 },
        { _id: "bill-lbp", tenantId: "tenant-a", clientId: "client-a", status: "open", currency: "LBP", total: 2_500 },
      ],
      payments: [],
    });
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a"] })).resolves.toEqual([
      { clientId: "client-a", byCurrency: [{ currency: "USD", amount: 1_000 }, { currency: "LBP", amount: 2_500 }] },
    ]);
  });

  it("fails a client balance closed when an approved payment currency differs from its bill", async () => {
    const { ctx } = fixture({
      bills: [{
        _id: "bill-a", tenantId: "tenant-a", clientId: "client-a",
        status: "open", currency: "USD", total: 1_000,
      }],
      payments: [{
        _id: "payment-a", tenantId: "tenant-a", clientId: "client-a",
        billId: "bill-a", status: "approved", currency: "LBP", amount: 250,
      }],
    });
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a"] })).resolves.toEqual([
      { clientId: "client-a", byCurrency: null },
    ]);
  });

  it("shares the 8,000-document ceiling across clients and fails closed after exhaustion", async () => {
    const { ctx, historyReads } = fixture({
      clients: [
        { _id: "client-a", tenantId: "tenant-a", balanceDue: 1 },
        { _id: "client-b", tenantId: "tenant-a", balanceDue: 2 },
      ],
      bills: [
        ...Array.from({ length: 7_999 }, (_, index) => ({
          _id: `bill-a-${index}`, tenantId: "tenant-a", clientId: "client-a", status: "open", currency: "USD", total: 1,
        })),
        { _id: "bill-b", tenantId: "tenant-a", clientId: "client-b", status: "open", currency: "USD", total: 10 },
      ],
      payments: [],
    });
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a", "client-b"] })).resolves.toEqual([
      { clientId: "client-a", byCurrency: [{ currency: "USD", amount: 7_999 }] },
      { clientId: "client-b", byCurrency: null },
    ]);
    expect(historyReads.count).toBeLessThanOrEqual(8_000);
  });

  it("rejects oversized batches before reading financial history", async () => {
    const { ctx, historyReads } = fixture();
    await expect(invoke(balancesForPage, ctx, {
      clientIds: Array.from({ length: 101 }, (_, index) => `client-${index}`),
    })).rejects.toThrow(/At most 100/);
    expect(historyReads.count).toBe(0);
  });

  it("does not expose the legacy balance cache from the general client list", async () => {
    const { ctx } = fixture();
    const clients = await invoke(list, ctx, {}) as Array<Record<string, unknown>>;
    expect(clients).toHaveLength(2);
    expect(clients.every((client) => !("balanceDue" in client))).toBe(true);
  });

  it("denies customer access to the staff batch endpoint before reading balances", async () => {
    const { ctx, historyReads } = fixture({ role: "customer" });
    await expect(invoke(balancesForPage, ctx, { clientIds: ["client-a"] })).rejects.toThrow(/recognized staff role/);
    expect(historyReads.count).toBe(0);
  });
});
