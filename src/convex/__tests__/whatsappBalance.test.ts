import { describe, expect, it, vi } from "vitest";
import { getLogForDispatch } from "../whatsapp";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture({ crossTenant = false, tooManyBills = false, mixedCurrency = false, deleting = false } = {}) {
  const log = {
    _id: "log-1",
    tenantId: "tenant-a",
    clientId: "client-a",
    to: "+96170000000",
    body: "Hello Ada — balance: … USD",
    templateBody: "Hello {{name}} — balance: {{balance}} {{currency}}",
    status: "pending",
  };
  const client = {
    _id: "client-a",
    tenantId: crossTenant ? "tenant-b" : "tenant-a",
    name: "Ada",
    family: "Lovelace",
    code: "CL-001",
    balanceDue: 999_999,
  };
  const rows: Record<string, Record<string, unknown>[]> = {
    bills: tooManyBills
      ? Array.from({ length: 8_001 }, (_, index) => ({
          _id: `bill-${index}`,
          clientId: "client-a",
          tenantId: "tenant-a",
          status: "open",
          currency: "USD",
          total: 100,
        }))
      : [
          { _id: "bill-1", clientId: "client-a", tenantId: "tenant-a", status: "open", currency: "USD", total: 1_250 },
          ...(mixedCurrency ? [{ _id: "bill-2", clientId: "client-a", tenantId: "tenant-a", status: "open", currency: "LBP", total: 2_000 }] : []),
        ],
    payments: [{
      _id: "payment-1",
      clientId: "client-a",
      tenantId: "tenant-a",
      billId: "bill-1",
      status: "approved",
      currency: "USD",
      amount: 250,
    }],
  };
  const ctx = {
    db: {
      get: vi.fn(async (id: string) => id === "log-1"
        ? log
        : id === "client-a"
          ? client
          : id === "tenant-a"
            ? { _id: "tenant-a", deletionStartedAt: deleting ? 1 : undefined }
            : null),
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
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
          take: async (count: number) => selected.slice(0, count),
          unique: async () => ({ currency: "USD" }),
        };
        return cursor;
      },
    },
  };
  return { ctx, log };
}

async function invoke(ctx: unknown) {
  return (getLogForDispatch as unknown as Handler)._handler(ctx, { logId: "log-1" });
}

describe("WhatsApp balance reminders", () => {
  it("renders the current balance from bills and approved payments, not the client cache", async () => {
    const { ctx } = fixture();
    await expect(invoke(ctx)).resolves.toMatchObject({
      to: "+96170000000",
      body: "Hello Ada — balance: 10 USD",
      tenantId: "tenant-a",
    });
  });

  it("refuses to render a queued message when its client belongs to another tenant", async () => {
    await expect(invoke(fixture({ crossTenant: true }).ctx)).rejects.toThrow(/outside its tenant/);
  });

  it("fails closed when authoritative history exceeds the safe read limit", async () => {
    await expect(invoke(fixture({ tooManyBills: true }).ctx)).rejects.toThrow(/safe reconciliation limit/);
  });

  it("does not render queued reminders after tenant deletion starts", async () => {
    await expect(invoke(fixture({ deleting: true }).ctx)).resolves.toBeNull();
  });

  it("renders mixed historical currencies with explicit per-amount labels", async () => {
    const { ctx } = fixture({ mixedCurrency: true });
    await expect(invoke(ctx)).resolves.toMatchObject({
      body: "Hello Ada — balance: 10 USD · 20 LBP ",
    });
  });
});
