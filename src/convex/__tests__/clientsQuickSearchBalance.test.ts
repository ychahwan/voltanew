import { describe, expect, it } from "vitest";
import { quickSearch } from "../clients";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { q: string }) => Promise<unknown>;
};

function fixture(historySize = 1, secondClientHistorySize = 0) {
  const readCounter = { value: 0 };
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: "collector", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{
      _id: "client-a",
      tenantId: "tenant-a",
      code: "CL-001",
      name: "Ada",
      family: "Lovelace",
      phone: "+96170000000",
      address: "Beirut",
      status: "active",
      balanceDue: 99_999,
    }, ...(secondClientHistorySize > 0 ? [{
      _id: "client-b",
      tenantId: "tenant-a",
      code: "CL-002",
      name: "Ada Second",
      family: "Lovelace",
      phone: "+96171111111",
      address: "Beirut",
      status: "active",
      balanceDue: 88_888,
    }] : [])],
    bills: [
      ...Array.from({ length: historySize }, (_, index) => ({
        _id: `bill-${index}`,
        tenantId: "tenant-a",
        clientId: "client-a",
        status: "open",
        currency: "USD",
        total: index === 0 ? 1_000 : 1,
      })),
      ...Array.from({ length: secondClientHistorySize }, (_, index) => ({
        _id: `bill-b-${index}`,
        tenantId: "tenant-a",
        clientId: "client-b",
        status: "open",
        currency: "USD",
        total: 100,
      })),
    ],
    payments: [{
      _id: "payment-1",
      tenantId: "tenant-a",
      clientId: "client-a",
      billId: "bill-0",
      status: "approved",
      currency: "USD",
      amount: 250,
    }],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
              gte: (field: string, value: unknown) => {
                selected = selected.filter((row) => String(row[field] ?? "") >= String(value));
                return q;
              },
              lt: (field: string, value: unknown) => {
                selected = selected.filter((row) => String(row[field] ?? "") < String(value));
                return q;
              },
            };
            select(q);
            return cursor;
          },
          withSearchIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              search: (field: string, value: string) => {
                const terms = value.toLowerCase().split(/\s+/);
                selected = selected.filter((row) => {
                  const text = String(row[field] ?? "").toLowerCase();
                  return terms.every((term) => text.includes(term));
                });
                return q;
              },
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
          take: async (limit: number) => {
            const rows = selected.slice(0, limit);
            if (table === "bills" || table === "payments") readCounter.value += rows.length;
            return rows;
          },
        };
        return cursor;
      },
    },
  };
  return { ctx, readCounter, tables };
}

const invoke = (ctx: unknown, q: string) =>
  (quickSearch as unknown as Handler)._handler(ctx, { q });

describe("client quick search balance integrity", () => {
  it("shows currency-scoped balance derived from bills and approved payments instead of the legacy cache", async () => {
    const { ctx } = fixture();
    await expect(invoke(ctx, "ada")).resolves.toMatchObject({
      available: true,
      results: [
        { _id: "client-a", balanceByCurrency: [{ currency: "USD", amount: 750 }] },
      ],
    });
    const { results } = await invoke(ctx, "ada") as { results: Array<Record<string, unknown>> };
    const [row] = results;
    expect(row).not.toHaveProperty("balanceDue");
    expect(row).not.toHaveProperty("address");
  });

  it("returns separate outstanding amounts for historical bills in different currencies", async () => {
    const { ctx, tables } = fixture();
    tables.bills.push({
      _id: "bill-lbp", tenantId: "tenant-a", clientId: "client-a",
      status: "open", currency: "LBP", total: 3000,
    });
    await expect(invoke(ctx, "ada")).resolves.toMatchObject({
      available: true,
      results: [{
        _id: "client-a",
        balanceByCurrency: [
          { currency: "USD", amount: 750 },
          { currency: "LBP", amount: 3000 },
        ],
      }],
    });
  });

  it("marks a mismatched-currency approved payment balance unavailable", async () => {
    const { ctx, tables } = fixture();
    tables.payments[0].currency = "LBP";
    await expect(invoke(ctx, "ada")).resolves.toMatchObject({
      available: true,
      results: [{ _id: "client-a", balanceByCurrency: null }],
    });
  });

  it("marks an over-limit balance unavailable rather than returning a stale cached amount", async () => {
    const { ctx } = fixture(8_001);
    await expect(invoke(ctx, "ada")).resolves.toMatchObject({
      available: true,
      results: [{ _id: "client-a", balanceByCurrency: null }],
    });
  });

  it("bounds the combined balance-history reads across all returned clients", async () => {
    const { ctx, readCounter } = fixture(5_000, 4_000);
    const { results: result } = await invoke(ctx, "ada") as { results: Array<{ _id: string; balanceByCurrency: Array<{ currency: string; amount: number }> | null }> };
    expect(result).toHaveLength(2);
    expect(result[0]?.balanceByCurrency).toEqual([{ currency: "USD", amount: 5_749 }]);
    expect(result[1]?.balanceByCurrency).toBeNull();
    expect(readCounter.value).toBeLessThanOrEqual(8_000);
  });
});
