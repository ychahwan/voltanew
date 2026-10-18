import { describe, expect, it } from "vitest";
import { analytics } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, never>) => Promise<unknown> };

function currentPeriods() {
  const now = new Date();
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
    return { year: date.getFullYear(), month: date.getMonth() + 1 };
  });
}

function fixture(billRows: Row[] = [], paymentRows: Row[] = []) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    bills: billRows,
    payments: paymentRows,
  };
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
            };
            select(q);
            return cursor;
          },
          take: async (limit: number) => selected.slice(0, limit),
        };
        return cursor;
      },
    },
  };
  return ctx;
}

const invoke = (ctx: unknown) =>
  (analytics as unknown as Handler)._handler(ctx, {});

describe("bounded bill analytics", () => {
  it("keeps single-currency trend and approved collection totals exact", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bill = {
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 1_000, status: "partial",
    };
    const payment = {
      _id: "payment-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
      currency: "USD", amount: 400, method: "cash", status: "approved",
    };

    await expect(invoke(fixture([bill], [payment]))).resolves.toMatchObject({
      available: true,
      methodTotals: { cash: 400, transfer: 0 },
      outcome: { paid: 0, partial: 1, open: 0, total: 1 },
      trend: expect.arrayContaining([
        expect.objectContaining({ billed: 1_000, collected: 400, outstanding: 600, billCount: 1 }),
      ]),
    });
  });

  it("does not combine bills denominated in different currencies", async () => {
    const [previous, current] = currentPeriods().slice(-2);
    const bills = [
      { _id: "bill-usd", tenantId: "tenant-a", clientId: "client-a", ...previous, currency: "USD", total: 1_000, status: "open" },
      { _id: "bill-lbp", tenantId: "tenant-a", clientId: "client-a", ...current, currency: "LBP", total: 90_000, status: "open" },
    ];
    await expect(invoke(fixture(bills))).resolves.toEqual({ available: false, reason: "mixed_currencies" });
  });

  it("returns unavailable rather than a partial trend above the per-period bill cap", async () => {
    const { year, month } = currentPeriods()[5]!;
    const bills = Array.from({ length: 251 }, (_, index) => ({
      _id: `bill-${index}`, tenantId: "tenant-a", clientId: "client-a", year, month,
      currency: "USD", total: 100, status: "open",
    }));
    await expect(invoke(fixture(bills))).resolves.toEqual({ available: false, reason: "history_limit" });
  });

  it("returns unavailable rather than a partial trend above the approved-payment cap", async () => {
    const payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: "unrelated-bill-${index}",
      currency: "USD", amount: 100, method: "cash", status: "approved",
    }));
    await expect(invoke(fixture([], payments))).resolves.toEqual({ available: false, reason: "history_limit" });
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
    await expect(invoke(fixture([bill], [payment]))).resolves.toEqual({
      available: false,
      reason: "invalid_financial_data",
    });
  });
});
