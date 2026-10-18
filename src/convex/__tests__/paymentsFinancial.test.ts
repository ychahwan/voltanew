import { describe, expect, it } from "vitest";
import { approve, approveMany, list, listWithBill, record } from "../payments";

type Row = Record<string, unknown> & { _id: string };

function fixture(options: {
  amount?: number;
  billTotal?: number;
  approved?: number;
  paymentClientId?: string;
  role?: string;
  paymentTenantId?: string;
  userTenantId?: string;
  billTenantId?: string;
  existingCollectorId?: string;
  paymentCreatedAt?: number;
} = {}) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role: options.role ?? "tenant_admin", tenantId: options.userTenantId ?? "tenant-a" }],
    tenants: [
      { _id: "tenant-a", archived: false },
      { _id: "tenant-b", archived: false },
    ],
    clients: [{ _id: "client-a", tenantId: "tenant-a", balanceDue: options.billTotal ?? 1000 }],
    bills: [{
      _id: "bill-a", tenantId: options.billTenantId ?? "tenant-a", clientId: "client-a", currency: "USD",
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
        status: "pending", collectedBy: options.existingCollectorId ?? "collector-a", createdAt: options.paymentCreatedAt ?? 1,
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
          take: async (count: number) => rows.slice(0, count),
          collect: async () => rows,
          first: async () => rows[0] ?? null,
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

async function invokeRecord(ctx: unknown, amount: number) {
  const fn = record as unknown as {
    _handler: (context: unknown, args: { billId: "bill-a"; amount: number; method: "cash" }) => Promise<string>;
  };
  return fn._handler(ctx, { billId: "bill-a", amount, method: "cash" });
}

describe("payment approval financial invariants", () => {
  it("does not expose a legacy cross-tenant linked client's collections to a customer", async () => {
    const { ctx, tables } = fixture({ role: "customer" });
    tables.clients[0].userId = "user-a";
    tables.clients[0].tenantId = "tenant-b";
    const call = (fn: unknown) => (fn as { _handler: (context: unknown, args: object) => Promise<unknown> })._handler(ctx, {});
    await expect(call(list)).resolves.toEqual([]);
    await expect(call(listWithBill)).resolves.toEqual([]);
  });

  it("does not join a foreign bill into a tenant's collection rows", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].tenantId = "tenant-b";
    const rows = await (listWithBill as unknown as {
      _handler: (context: unknown, args: object) => Promise<Array<{ billYear?: number; billNumber?: number }>>;
    })._handler(ctx, {});
    expect(rows).toHaveLength(1);
    expect(rows[0].billYear).toBeUndefined();
    expect(rows[0].billNumber).toBeUndefined();
  });

  it("records a pending collection using bill-owned tenant, client, and currency data", async () => {
    const { ctx, tables } = fixture({ role: "collector" });
    const id = await invokeRecord(ctx, 300);
    expect(tables.payments.find((payment) => payment._id === id)).toMatchObject({
      tenantId: "tenant-a",
      clientId: "client-a",
      billId: "bill-a",
      currency: "USD",
      amount: 300,
      status: "pending",
      collectedBy: "user-a",
    });
    expect(tables.events[tables.events.length - 1]).toMatchObject({ type: "payment.created", clientId: "client-a" });
  });

  it("rejects a caller-supplied note that impersonates an office adjustment", async () => {
    const { ctx, tables } = fixture({ role: "collector" });
    const before = tables.payments.length;
    const fn = record as unknown as {
      _handler: (context: unknown, args: { billId: string; amount: number; method: string; note: string }) => Promise<unknown>;
    };
    await expect(fn._handler(ctx, {
      billId: "bill-a", amount: 300, method: "cash", note: "Office adjustment",
    })).rejects.toThrow(/reserved/i);
    expect(tables.payments).toHaveLength(before);
  });

  it("rejects unauthorized, cross-tenant, unsafe, and over-reserved collection attempts", async () => {
    await expect(invokeRecord(fixture({ role: "field_operator" }).ctx, 100)).rejects.toThrow(/Forbidden/);
    await expect(invokeRecord(fixture({ role: "collector", userTenantId: "tenant-b" }).ctx, 100)).rejects.toThrow(/wrong tenant/);
    await expect(invokeRecord(fixture().ctx, Number.MAX_SAFE_INTEGER + 1)).rejects.toThrow(/positive integer of cents/);
    await expect(invokeRecord(fixture().ctx, 801)).rejects.toThrow(/exceeds remaining due/);
  });

  it("rejects an exact repeat by the same collector while the first submission is pending", async () => {
    const { ctx, tables } = fixture({
      role: "collector",
      existingCollectorId: "user-a",
      paymentCreatedAt: Date.now() - 1_000,
    });
    await expect(invokeRecord(ctx, 200)).rejects.toThrow(/just recorded/);
    expect(tables.payments).toHaveLength(1);
    expect(tables.events).toHaveLength(0);
  });

  it("fails closed when one bill exceeds the bounded payment-history limit", async () => {
    const { ctx, tables } = fixture();
    for (let index = 0; index < 8_000; index++) {
      tables.payments.push({
        _id: `history-${index}`,
        tenantId: "tenant-a",
        clientId: "client-a",
        billId: "bill-a",
        currency: "USD",
        amount: 1,
        status: "rejected",
        collectedBy: "collector-a",
        createdAt: index,
      });
    }

    await expect(invokeRecord(ctx, 1)).rejects.toThrow(/too many payment records/);
    expect(tables.events).toHaveLength(0);
  });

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

  it("fails before writes when the bulk approved total exceeds safe integer cents", async () => {
    const { ctx, tables } = fixture({ amount: Number.MAX_SAFE_INTEGER, billTotal: Number.MAX_SAFE_INTEGER });
    tables.clients.push({ _id: "client-b", tenantId: "tenant-a", balanceDue: Number.MAX_SAFE_INTEGER });
    tables.bills.push({
      _id: "bill-b", tenantId: "tenant-a", clientId: "client-b", currency: "USD",
      total: Number.MAX_SAFE_INTEGER, status: "open",
    });
    tables.payments.push({
      _id: "payment-b", tenantId: "tenant-a", clientId: "client-b", billId: "bill-b",
      currency: "USD", amount: Number.MAX_SAFE_INTEGER, status: "pending",
      collectedBy: "collector-a", createdAt: 2,
    });
    const fn = approveMany as unknown as {
      _handler: (context: unknown, args: { ids: ["payment-a", "payment-b"] }) => Promise<unknown>;
    };

    await expect(fn._handler(ctx, { ids: ["payment-a", "payment-b"] }))
      .rejects.toThrow(/Bulk approved collection total exceeds safe integer cents/);
    expect(tables.payments.filter((payment) => payment.status === "pending")).toHaveLength(2);
    expect(tables.events).toHaveLength(0);
  });

  it("fails bulk approval before writes when combined bill histories exceed the aggregate read budget", async () => {
    const { ctx, tables } = fixture({ amount: 100, billTotal: 1000 });
    tables.clients.push({ _id: "client-b", tenantId: "tenant-a", balanceDue: 1000 });
    tables.bills.push({
      _id: "bill-b", tenantId: "tenant-a", clientId: "client-b", currency: "USD",
      total: 1000, status: "open",
    });
    tables.payments.push({
      _id: "payment-b", tenantId: "tenant-a", clientId: "client-b", billId: "bill-b",
      currency: "USD", amount: 100, status: "pending", collectedBy: "collector-a", createdAt: 2,
    });
    for (let index = 0; index < 4_000; index++) {
      tables.payments.push({
        _id: `history-a-${index}`, tenantId: "tenant-a", clientId: "client-a", billId: "bill-a",
        currency: "USD", amount: 1, status: "rejected", collectedBy: "collector-a", createdAt: index + 10,
      });
      tables.payments.push({
        _id: `history-b-${index}`, tenantId: "tenant-a", clientId: "client-b", billId: "bill-b",
        currency: "USD", amount: 1, status: "rejected", collectedBy: "collector-a", createdAt: index + 10,
      });
    }
    const fn = approveMany as unknown as {
      _handler: (context: unknown, args: { ids: ["payment-a", "payment-b"] }) => Promise<unknown>;
    };

    await expect(fn._handler(ctx, { ids: ["payment-a", "payment-b"] })).rejects.toThrow(/aggregate history read budget/);
    expect(tables.payments.find((payment) => payment._id === "payment-a")?.status).toBe("pending");
    expect(tables.payments.find((payment) => payment._id === "payment-b")?.status).toBe("pending");
    expect(tables.events).toHaveLength(0);
  });
});
