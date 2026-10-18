import { describe, expect, it } from "vitest";
import { detail, get, listForClient, listForPrint, overdueAgeingSummary, overdueSummary, overrideStatus, voidAllForPeriod, voidBill } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };
const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as Handler)._handler(ctx, args);

function fixture(role = "tenant_admin", userTenant = "tenant-a") {
  const now = Date.now();
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role, tenantId: userTenant }],
    tenants: [{ _id: "tenant-a", name: "A", archived: false }, { _id: "tenant-b", name: "B", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", name: "Ada", balanceDue: 0 },
      { _id: "client-b", tenantId: "tenant-b", name: "Bela", balanceDue: 0 },
    ],
    bills: [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 9, currency: "USD", total: 1000, status: "paid", dueDate: now - 86_400_000, lines: [], createdAt: now, updatedAt: now },
      { _id: "bill-b", tenantId: "tenant-b", clientId: "client-b", year: 2026, month: 9, currency: "USD", total: 500, status: "open", lines: [], createdAt: now, updatedAt: now },
    ],
    payments: [{ _id: "settlement-a", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 1000, currency: "USD", status: "approved", note: "Office settlement", createdAt: now }],
    settings: [],
    events: [],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      normalizeId: (table: string, id: string) => table === "bills" && tables.bills.some((bill) => bill._id === id) ? id : null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => { selected = selected.filter((row) => row[field] === value); return q; },
              lt: (field: string, value: number) => { selected = selected.filter((row) => typeof row[field] === "number" && (row[field] as number) < value); return q; },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
          take: async (count: number) => selected.slice(0, count),
          paginate: async ({ numItems }: { numItems: number }) => ({
            page: selected.slice(0, numItems),
            isDone: selected.length <= numItems,
            continueCursor: "next",
          }),
          unique: async () => selected[0] ?? null,
        };
        return cursor;
      },
      patch: async (id: string, value: Record<string, unknown>) => {
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error("Missing row");
        Object.assign(row, value);
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length + 1}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
    },
  };
  return { ctx, tables };
}

describe("bill financial and tenant integrity", () => {
  it("does not count an existing office settlement twice when paid is applied again", async () => {
    const { ctx, tables } = fixture();
    await invoke(overrideStatus, ctx, { id: "bill-a", status: "paid" });
    expect(tables.payments).toHaveLength(1);
    expect(tables.payments[0].status).toBe("approved");
    expect(tables.clients[0].balanceDue).toBe(0);
  });

  it("limits platform-admin print lookups to the selected tenant", async () => {
    const { ctx } = fixture("platform_admin", "tenant-a");
    const result = await invoke(listForPrint, ctx, { ids: ["bill-a", "bill-b"] });
    expect((result as Row[]).map((row) => row._id)).toEqual(["bill-a"]);
  });

  it("fails closed on a bill linked to a foreign client's identity", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].clientId = "client-b";
    await expect(invoke(get, ctx, { id: "bill-a" })).resolves.toBeNull();
    await expect(invoke(detail, ctx, { id: "bill-a" })).resolves.toBeNull();
    await expect(invoke(listForPrint, ctx, { ids: ["bill-a"] })).resolves.toEqual([]);
  });

  it("does not display a foreign payment as money received on a local bill", async () => {
    const { ctx, tables } = fixture();
    tables.payments[0].tenantId = "tenant-b";
    await expect(invoke(detail, ctx, { id: "bill-a" })).rejects.toThrow(/Bill\/payment relationship/);
    await expect(invoke(listForPrint, ctx, { ids: ["bill-a"] })).rejects.toThrow(/Bill\/payment relationship/);
  });

  it("denies cross-tenant and unauthenticated bill access", async () => {
    const platform = fixture("platform_admin", "tenant-a");
    await expect(invoke(listForClient, platform.ctx, { clientId: "client-b" })).resolves.toEqual([]);
    await expect(invoke(overrideStatus, platform.ctx, { id: "bill-b", status: "paid" })).rejects.toThrow(/wrong tenant/);
    const unauthenticated = { ...platform.ctx, auth: { getUserIdentity: async () => null } };
    await expect(invoke(listForPrint, unauthenticated, { ids: ["bill-a"] })).rejects.toThrow(/Not authenticated/);
    expect(platform.tables.payments).toHaveLength(1);
  });

  it("returns only a linked customer's printable bill and ignores malformed IDs", async () => {
    const { ctx, tables } = fixture("customer");
    tables.clients[0].userId = "admin";
    const result = await invoke(listForPrint, ctx, { ids: ["bill-a", "bill-b", "not-an-id"] });
    expect((result as Row[]).map((row) => row._id)).toEqual(["bill-a"]);
  });

  it("refuses to void a bill with a pending collection", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments[0].status = "pending";
    await expect(invoke(voidBill, ctx, { id: "bill-a" })).rejects.toThrow(/recorded collections/);
    expect(tables.bills[0].status).toBe("open");
  });

  it("bulk void recomputes a stale client cache from remaining authoritative bills", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = [];
    tables.clients[0].balanceDue = 9_999;
    tables.bills.push({
      _id: "bill-a-older", tenantId: "tenant-a", clientId: "client-a", year: 2026,
      month: 8, currency: "USD", total: 300, status: "open", createdAt: Date.now(),
    });

    await expect(invoke(voidAllForPeriod, ctx, { year: 2026, month: 9 }))
      .resolves.toMatchObject({ voided: 1, skippedWithPayments: 0 });
    expect(tables.bills[0].status).toBe("void");
    expect(tables.clients[0].balanceDue).toBe(300);
    expect(tables.events.filter((event) => event.type === "bill.voided")).toHaveLength(1);
  });

  it("rejects invalid bulk-void page sizes before changing bills", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    await expect(invoke(voidAllForPeriod, ctx, { year: 2026, month: 9, maxBills: Number.NaN }))
      .rejects.toThrow(/Invalid bulk void page size/);
    expect(tables.bills[0].status).toBe("open");
  });

  it("does not allow a smaller partial override than real approved money", async () => {
    const { ctx, tables } = fixture();
    tables.payments[0].note = "cash at office";
    await expect(invoke(overrideStatus, ctx, { id: "bill-a", status: "partial", collected: 500 }))
      .rejects.toThrow(/below existing approved payments/);
    expect(tables.payments).toHaveLength(1);
  });

  it("reports overdue remaining due, excluding bills without a due date", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "partial";
    tables.payments[0].amount = 600;
    tables.bills[1].tenantId = "tenant-a";
    tables.bills[1].dueDate = undefined;
    await expect(invoke(overdueSummary, ctx, {})).resolves.toMatchObject({
      available: true,
      count: 1,
      currencies: [{ currency: "USD", count: 1, amount: 400 }],
    });
  });

  it("keeps overdue totals in their original bill currencies", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "partial";
    tables.payments[0].amount = 600;
    tables.bills[1].tenantId = "tenant-a";
    tables.bills[1].status = "open";
    tables.bills[1].currency = "LBP";
    tables.bills[1].dueDate = Date.now() - 86_400_000;
    const result = await invoke(overdueAgeingSummary, ctx, {}) as {
      available: boolean;
      count: number;
      currencies: Array<{ currency: string; count: number; amount: number }>;
    };
    expect(result.available).toBe(true);
    expect(result.count).toBe(2);
    expect(result.currencies.map(({ currency, count, amount }) => ({ currency, count, amount })))
      .toEqual([{ currency: "USD", count: 1, amount: 400 }, { currency: "LBP", count: 1, amount: 500 }]);
  });

  it("returns no partial ageing result when overdue bill history exceeds its bound", async () => {
    const { ctx, tables } = fixture();
    tables.bills = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `overdue-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 9,
      currency: "USD",
      total: 1_000,
      status: "open",
      dueDate: Date.now() - 86_400_000,
      lines: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }));
    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toEqual({
      available: false,
      count: 0,
      currencies: [],
    });
  });

  it("returns no partial ageing result when linked payment history exceeds its bound", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = Array.from({ length: 3_001 }, (_, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      billId: "bill-a",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
      createdAt: Date.now(),
    }));
    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toEqual({
      available: false,
      count: 0,
      currencies: [],
    });
  });

  it("does not let unrelated tenant payment history hide a small overdue summary", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `unrelated-payment-${index}`,
      tenantId: "tenant-a",
      billId: "another-bill",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
      createdAt: Date.now(),
    }));

    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toMatchObject({
      available: true,
      count: 1,
      currencies: [{ currency: "USD", amount: 1_000 }],
    });
  });
});
