import { describe, expect, it } from "vitest";
import { detail, listForClientWithState } from "../bills";
import { MAX_BALANCE_HISTORY_DOCUMENTS } from "../clientBalance";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { clientId: string }) => Promise<
    | { available: true; bills: Array<{ paidAmount: number; pendingAmount: number; dueAmount: number }> }
    | { available: false }
  >;
};

function fixture(options?: { bills?: Row[]; payments?: Row[] }) {
  const rows: Record<string, Row[]> = {
    users: [{ _id: "staff", role: "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a" }],
    bills: options?.bills ?? [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 1, total: 1_000, currency: "USD", status: "partial", lines: [], createdAt: 1 },
    ],
    payments: options?.payments ?? [
      { _id: "approved", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 300, currency: "USD", status: "approved" },
      { _id: "pending", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 100, currency: "USD", status: "pending" },
    ],
  };
  let paymentRowsRead = 0;
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "staff" }) },
    db: {
      get: async (id: string) => Object.values(rows).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = { eq: (field: string, value: unknown) => {
              selected = selected.filter((row) => row[field] === value);
              return q;
            } };
            select(q);
            return cursor;
          },
          take: async (count: number) => {
            if (table === "payments") paymentRowsRead += Math.min(count, selected.length);
            return selected.slice(0, count);
          },
          unique: async () => selected[0] ?? null,
        };
        return cursor;
      },
    },
  };
  return { ctx, getPaymentRowsRead: () => paymentRowsRead };
}

describe("client bill history bounds", () => {
  const handler = listForClientWithState as unknown as Handler;

  it("returns exact per-currency bill payment state within the read budget", async () => {
    const { ctx } = fixture();

    await expect(handler._handler(ctx, { clientId: "client-a" })).resolves.toEqual({
      available: true,
      bills: [expect.objectContaining({ paidAmount: 300, pendingAmount: 100, dueAmount: 700 })],
    });
  });

  it("fails closed when the client's bill history exceeds the operation limit", async () => {
    const bills = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `bill-${index}`, tenantId: "tenant-a", clientId: "client-a", year: 2020,
      month: 1, total: 100, currency: "USD", status: "open", lines: [], createdAt: index,
    }));
    const { ctx, getPaymentRowsRead } = fixture({ bills, payments: [] });

    await expect(handler._handler(ctx, { clientId: "client-a" })).resolves.toEqual({ available: false });
    expect(getPaymentRowsRead()).toBe(0);
  });

  it("does not present a complete balance when a linked bill has a different tenant", async () => {
    const { ctx, getPaymentRowsRead } = fixture({
      bills: [
        { _id: "foreign-linked-bill", tenantId: "tenant-b", clientId: "client-a", year: 2026, month: 1, total: 100, currency: "USD", status: "open", lines: [], createdAt: 1 },
      ],
      payments: [],
    });

    await expect(handler._handler(ctx, { clientId: "client-a" })).resolves.toEqual({ available: false });
    expect(getPaymentRowsRead()).toBe(0);
  });

  it("fails closed rather than returning partially enriched history over the shared payment budget", async () => {
    const payments = Array.from({ length: MAX_BALANCE_HISTORY_DOCUMENTS + 1 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", billId: "bill-a", clientId: "client-a",
      amount: 1, currency: "USD", status: "approved",
    }));
    const { ctx, getPaymentRowsRead } = fixture({ payments });

    await expect(handler._handler(ctx, { clientId: "client-a" })).resolves.toEqual({ available: false });
    expect(getPaymentRowsRead()).toBe(MAX_BALANCE_HISTORY_DOCUMENTS + 1);
  });
});

describe("bill detail payment-history bound", () => {
  const handler = detail as unknown as {
    _handler: (ctx: unknown, args: { id: string }) => Promise<{ available: boolean }>;
  };

  it("returns an explicit unavailable state rather than partial details above the payment cap", async () => {
    const payments = Array.from({ length: MAX_BALANCE_HISTORY_DOCUMENTS + 1 }, (_, index) => ({
      _id: `payment-${index}`, tenantId: "tenant-a", billId: "bill-a", clientId: "client-a",
      amount: 1, currency: "USD", status: "approved",
    }));
    const { ctx } = fixture({ payments });

    await expect(handler._handler(ctx, { id: "bill-a" })).resolves.toEqual({ available: false });
  });
});
