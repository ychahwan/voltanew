import { describe, expect, it } from "vitest";
import { analytics, analyticsPage } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };

function currentPeriods() {
  const now = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    return { year: date.getFullYear(), month: date.getMonth() + 1 };
  });
}

function fixture(
  billRows: Row[] = [],
  paymentRows: Row[] = [],
  caller: { role?: string; tenantId?: string } = {},
  trackPaymentConcurrency = false,
) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: caller.role ?? "tenant_admin", tenantId: caller.tenantId ?? "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    bills: billRows,
    payments: paymentRows,
  };
  let activePaymentTakes = 0;
  let maxConcurrentPaymentTakes = 0;
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
              gte: (field: string, value: number) => {
                selected = selected.filter((row) => Number(row[field]) >= value);
                return q;
              },
              lte: (field: string, value: number) => {
                selected = selected.filter((row) => Number(row[field]) <= value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          order: () => cursor,
          take: async (limit: number) => {
            if (table === "payments" && trackPaymentConcurrency) {
              activePaymentTakes += 1;
              maxConcurrentPaymentTakes = Math.max(maxConcurrentPaymentTakes, activePaymentTakes);
              await new Promise((resolve) => setTimeout(resolve, 0));
              const result = selected.slice(0, limit);
              activePaymentTakes -= 1;
              return result;
            }
            return selected.slice(0, limit);
          },
          paginate: async ({ cursor: pageCursor, numItems }: { cursor?: string | null; numItems: number }) => {
            const start = Number(pageCursor ?? 0);
            const page = selected.slice(start, start + numItems);
            const next = start + page.length;
            return { page, isDone: next >= selected.length, continueCursor: String(next) };
          },
        };
        return cursor;
      },
    },
  };
  return { ctx, maxConcurrentPaymentTakes: () => maxConcurrentPaymentTakes };
}

const invoke = (ctx: unknown) =>
  (analytics as unknown as Handler)._handler(ctx, {});
const invokePage = (ctx: unknown, year: number, month: number, cursor: string | null = null) =>
  (analyticsPage as unknown as Handler)._handler(ctx, {
    year,
    month,
    paginationOpts: { cursor, numItems: 50 },
  });

describe("bounded bill analytics", () => {
  it("keeps single-currency trend and approved collection totals exact", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "LBP", total: 1_000, status: "partial",
    };
    const payment = {
      _id: "payment-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
      currency: "LBP", amount: 400, method: "cash", status: "approved",
    };

    await expect(invoke(fixture([bill], [payment]).ctx)).resolves.toMatchObject({
      available: true,
      currency: "LBP",
      methodTotals: { cash: 400, transfer: 0 },
      outcome: { paid: 0, partial: 1, open: 0, total: 1 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 1_000, collected: 400, outstanding: 600, billCount: 1 }),
      ]),
    });
  });

  it("bounds concurrent payment enrichment while preserving exact totals across larger bill pages", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bills = Array.from({ length: 13 }, (_, index) => ({
      _id: `bill-${index}`, tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 1_000, status: "open",
    }));
    const payments = bills.map((bill, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: bill._id,
      currency: "USD", amount: 100, method: "cash", status: "approved",
    }));
    const state = fixture(bills, payments, {}, true);
    const result = await invoke(state.ctx) as {
      available: true;
      trend: Array<{ billed: number; collected: number; billCount: number }>;
    };

    expect(result.available).toBe(true);
    expect(result.trend[result.trend.length - 1]).toMatchObject({
      billed: 13_000,
      collected: 1_300,
      billCount: 13,
    });
    expect(state.maxConcurrentPaymentTakes()).toBe(4);
  });

  it("does not combine bills denominated in different currencies", async () => {
    const [previous, current] = currentPeriods().slice(-2);
    const bills = [
      { _id: "bill-usd", tenantId: "tenant-a", clientId: "client-a", ...previous, currency: "USD", total: 1_000, status: "open" },
      { _id: "bill-lbp", tenantId: "tenant-a", clientId: "client-a", ...current, currency: "LBP", total: 90_000, status: "open" },
    ];
    await expect(invoke(fixture(bills).ctx)).resolves.toEqual({ available: false, reason: "mixed_currencies" });
  });

  it("returns unavailable rather than a partial trend above the per-period bill cap", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bills = Array.from({ length: 251 }, (_, index) => ({
      _id: `bill-${index}`, tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 100, status: "open",
    }));
    await expect(invoke(fixture(bills).ctx)).resolves.toEqual({ available: false, reason: "history_limit" });
  });

  it("ignores approved payment history unrelated to bills in the chart window", async () => {
    const payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: "unrelated-bill-${index}",
      currency: "USD", amount: 100, method: "cash", status: "approved",
    }));
    await expect(invoke(fixture([], payments).ctx)).resolves.toMatchObject({ available: true });
  });

  it("fails closed when payments linked to summarized bills exceed the read budget", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 200_000, status: "open",
    };
    const payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
      currency: "USD", amount: 100, method: "cash", status: "approved",
    }));
    await expect(invoke(fixture([bill], payments).ctx)).resolves.toEqual({ available: false, reason: "history_limit" });
  });

  it("fails closed on inconsistent payment ownership or amount data", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 1_000, status: "open",
    };
    const payment = {
      _id: "payment-a", tenantId: "tenant-a", clientId: "foreign-client", billId: "bill-a",
      currency: "USD", amount: 400, method: "cash", status: "approved",
    };
    await expect(invoke(fixture([bill], [payment]).ctx)).resolves.toEqual({
      available: false,
      reason: "invalid_financial_data",
    });
  });
});

describe("paginated Overview analytics", () => {
  it("returns no financial rows for customer callers", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 100, status: "open",
    };
    await expect(invokePage(fixture([bill], [], { role: "customer" }).ctx, year, month)).resolves.toMatchObject({
      page: [],
      isDone: true,
    });
  });

  it("keeps cross-tenant bills out of a tenant's cursor pages", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bills = [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month, currency: "USD", total: 100, status: "open" },
      { _id: "bill-b", tenantId: "tenant-b", clientId: "client-b", year, month, currency: "USD", total: 900, status: "open" },
    ];
    await expect(invokePage(fixture(bills).ctx, year, month)).resolves.toMatchObject({
      page: [{ kind: "bill", total: 100 }],
      isDone: true,
    });
  });

  it("streams more than 250 monthly bills through tenant year/month pages", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bills = Array.from({ length: 301 }, (_, index) => ({
      _id: `bill-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      year,
      month,
      currency: "USD",
      total: 100,
      status: "open",
    }));
    const ctx = fixture(bills).ctx;
    const first = await invokePage(ctx, year, month) as { page: unknown[]; isDone: boolean; continueCursor: string };
    expect(first.page).toHaveLength(50);
    expect(first.isDone).toBe(false);
    let cursor: string | null = first.continueCursor;
    let count = first.page.length;
    let done = false;
    while (!done) {
      const next = await invokePage(ctx, year, month, cursor) as { page: unknown[]; isDone: boolean; continueCursor: string };
      count += next.page.length;
      cursor = next.continueCursor;
      done = next.isDone;
    }
    expect(count).toBe(301);
  });

  it("keeps each page bounded and reports corrupt or oversized payment histories", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 200_000, status: "open",
    };
    const payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
      currency: "USD", amount: 100, method: "cash", status: "approved",
    }));
    await expect(invokePage(fixture([bill], payments).ctx, year, month)).resolves.toMatchObject({
      page: [{ kind: "unavailable", reason: "history_limit" }],
      isDone: true,
    });
  });
});
