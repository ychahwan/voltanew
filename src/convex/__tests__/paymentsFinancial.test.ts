import { describe, expect, it } from "vitest";
import { approve, approveMany } from "../payments";

type Row = Record<string, unknown> & { _id: string };

function fixture(options: {
  amount?: number;
  billTotal?: number;
  approved?: number;
  paymentClientId?: string;
  role?: string;
  paymentTenantId?: string;
} = {}) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: options.role ?? "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a", balanceDue: options.billTotal ?? 1000 }],
    bills: [{
      _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", currency: "USD",
      total: options.billTotal ?? 1000, status: "open",
    }],
    payments: [
      ...(options.approved ? [{
        _id: "approved-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
        currency: "USD", amount: options.approved, status: "approved",
      }] : []),
      {
        _id: "payment-a", tenantId: options.paymentTenantId ?? "tenant-a", clientId: options.paymentClientId ?? "client-a",
        billId: "bill-a", currency: "USD", amount: options.amount ?? 200,
        status: "pending", collectedBy: "collector-a", createdAt: 1,
      },
    ],
    events: [],
  };

  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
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
        };
        return cursor;
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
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

async function invoke(ctx: unknown) {
  const fn = approve as unknown as {
    _handler: (context: unknown, args: { id: "payment-a" }) => Promise<void>;
  };
  return fn._handler(ctx, { id: "payment-a" });
}

describe("payment approval financial invariants", () => {
  it("marks a partially settled bill partial and decreases the outstanding balance", async () => {
    const { ctx, tables } = fixture({ amount: 200, billTotal: 1000 });
    await invoke(ctx);
    expect(tables.payments.find((p) => p._id === "payment-a")?.status).toBe("approved");
    expect(tables.bills[0].status).toBe("partial");
    expect(tables.clients[0].balanceDue).toBe(800);
  });

  it("rejects an approval that would over-collect the bill", async () => {
    const { ctx, tables } = fixture({ amount: 300, billTotal: 1000, approved: 800 });
    await expect(invoke(ctx)).rejects.toThrow(/exceed the bill total/);
    expect(tables.payments.find((p) => p._id === "payment-a")?.status).toBe("pending");
    expect(tables.bills[0].status).toBe("open");
  });

  it("rejects a payment whose client does not match its bill", async () => {
    const { ctx, tables } = fixture({ paymentClientId: "client-foreign" });
    await expect(invoke(ctx)).rejects.toThrow(/relationship is inconsistent/);
    expect(tables.payments.find((p) => p._id === "payment-a")?.status).toBe("pending");
  });

  it("denies non-admin approval and cross-tenant payment access", async () => {
    const unauthorized = fixture({ role: "collector" });
    await expect(invoke(unauthorized.ctx)).rejects.toThrow(/Forbidden/);
    expect(unauthorized.tables.payments.find((p) => p._id === "payment-a")?.status).toBe("pending");

    const foreign = fixture({ paymentTenantId: "tenant-b" });
    await expect(invoke(foreign.ctx)).rejects.toThrow(/wrong tenant/);
    expect(foreign.tables.payments.find((p) => p._id === "payment-a")?.status).toBe("pending");
  });

  it("sets a fully covered bill paid and reduces the balance to zero", async () => {
    const { ctx, tables } = fixture({ amount: 200, billTotal: 1000, approved: 800 });
    await invoke(ctx);
    expect(tables.bills[0].status).toBe("paid");
    expect(tables.clients[0].balanceDue).toBe(0);
  });

  it("deduplicates payment IDs in a bulk approval request", async () => {
    const { ctx, tables } = fixture({ amount: 1000, billTotal: 1000 });
    const fn = approveMany as unknown as {
      _handler: (context: unknown, args: { ids: ["payment-a", "payment-a"] }) => Promise<unknown>;
    };
    await fn._handler(ctx, { ids: ["payment-a", "payment-a"] });
    expect(tables.events).toHaveLength(1);
    expect(tables.payments.filter((p) => p.status === "approved")).toHaveLength(1);
  });
});
