import { describe, expect, it, vi } from "vitest";
import { applyReconciliation, previewReconciliation } from "../clientBalance";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }, { _id: "tenant-b", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", code: "CL-001", name: "Ada", balanceDue: 1500 },
      { _id: "client-b", tenantId: "tenant-b", code: "CL-002", name: "Other", balanceDue: 900 },
    ],
    bills: [
      { _id: "bill-open", tenantId: "tenant-a", clientId: "client-a", total: 1000, status: "open" },
      { _id: "bill-partial", tenantId: "tenant-a", clientId: "client-a", total: 500, status: "partial" },
      { _id: "bill-void", tenantId: "tenant-a", clientId: "client-a", total: 900, status: "void" },
      { _id: "bill-other", tenantId: "tenant-b", clientId: "client-b", total: 900, status: "open" },
    ],
    payments: [
      { _id: "payment-approved", tenantId: "tenant-a", clientId: "client-a", billId: "bill-open", status: "approved", amount: 200 },
      { _id: "payment-pending", tenantId: "tenant-a", clientId: "client-a", billId: "bill-partial", status: "pending", amount: 300 },
      { _id: "payment-partial", tenantId: "tenant-a", clientId: "client-a", billId: "bill-partial", status: "approved", amount: 100 },
    ],
    events: [],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    db: {
      get: async (id: string) =>
        Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: vi.fn((table: string) => {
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
          paginate: async ({ numItems, cursor }: { numItems: number; cursor: string | null }) => {
            const offset = cursor ? Number(cursor) : 0;
            const page = rows.slice(offset, offset + numItems);
            const nextOffset = offset + page.length;
            return {
              page,
              continueCursor: String(nextOffset),
              isDone: nextOffset >= rows.length,
            };
          },
          take: async (count: number) => rows.slice(0, count),
          collect: async () => rows,
        };
        return cursor;
      }),
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index !== -1) rows[index] = { ...rows[index], ...patch };
        }
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const row = { ...value, _id: `${table}-${tables[table].length}` };
        tables[table].push(row);
        return row._id;
      },
    },
  };
  return { ctx, tables };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as Handler)._handler(ctx, args);
}

describe("client balance reconciliation", () => {
  it("returns only clients with balance differences in cursor pages", async () => {
    const { ctx, tables } = fixture();
    tables.clients.push(...Array.from({ length: 30 }, (_, index) => ({
      _id: `client-extra-${index}`,
      tenantId: "tenant-a",
      code: `CL-${String(index + 10).padStart(5, "0")}`,
      name: `Client ${index}`,
      balanceDue: index === 29 ? 100 : 0,
    })));

    const first = await invoke(previewReconciliation, ctx, {}) as {
      rows: Array<Record<string, unknown>>;
      isDone: boolean;
      continueCursor: string | null;
    };
    expect(first.rows.map((row) => row.clientId)).toEqual(["client-a"]);
    expect(first.isDone).toBe(false);

    const next = await invoke(previewReconciliation, ctx, { cursor: first.continueCursor }) as {
      rows: Array<Record<string, unknown>>;
      isDone: boolean;
    };
    expect(next.rows.map((row) => row.clientId)).toEqual(["client-extra-29"]);
    expect(next.isDone).toBe(true);
  });

  it("previews authoritative balances without changing client records", async () => {
    const { ctx, tables } = fixture();
    const result = await invoke(previewReconciliation, ctx, {}) as {
      rows: Array<Record<string, unknown>>;
      isDone: boolean;
    };

    expect(result.rows).toContainEqual({
      clientId: "client-a",
      code: "CL-001",
      name: "Ada",
      storedBalanceDue: 1500,
      authoritativeBalanceDue: 1200,
      difference: -300,
    });
    expect(result.rows.map((row) => row.clientId)).toEqual(["client-a"]);
    expect(result.isDone).toBe(true);
    expect(tables.clients[0].balanceDue).toBe(1500);
    expect(tables.events).toHaveLength(0);
  });

  it("applies only a reviewed, still-current batch and records each correction", async () => {
    const { ctx, tables } = fixture();
    const result = await invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [{
        clientId: "client-a",
        expectedStoredBalanceDue: 1500,
        expectedAuthoritativeBalanceDue: 1200,
      }],
    });

    expect(result).toEqual({ updated: 1, unchanged: 0 });
    expect(tables.clients[0].balanceDue).toBe(1200);
    expect(tables.events).toHaveLength(1);
    expect(tables.events[0]).toMatchObject({
      tenantId: "tenant-a",
      type: "client.balance_reconciled",
      entityId: "client-a",
      actorId: "admin",
    });
  });

  it("refuses to apply a preview after the cached balance changed", async () => {
    const { ctx } = fixture();
    await expect(invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [{
        clientId: "client-a",
        expectedStoredBalanceDue: 1400,
        expectedAuthoritativeBalanceDue: 1200,
      }],
    })).rejects.toThrow(/changed after preview/);
  });

  it("refuses to apply if bill or payment history changed after preview", async () => {
    const { ctx } = fixture();
    await ctx.db.patch("bill-open", { total: 1100 });
    await expect(invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [{
        clientId: "client-a",
        expectedStoredBalanceDue: 1500,
        expectedAuthoritativeBalanceDue: 1200,
      }],
    })).rejects.toThrow(/history changed after preview/);
  });

  it("fails closed for histories above the bounded per-client read limit", async () => {
    const { ctx, tables } = fixture();
    tables.bills.push(...Array.from({ length: 8_001 }, (_, index) => ({
      _id: `old-bill-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      total: 1,
      status: "open",
    })));
    await expect(invoke(previewReconciliation, ctx, {})).rejects.toThrow(/safe reconciliation limit/);
    expect(tables.clients[0].balanceDue).toBe(1500);
    expect(tables.events).toHaveLength(0);
  });

  it("rejects cross-tenant clients and multi-client batches", async () => {
    const { ctx } = fixture();
    await expect(invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [{
        clientId: "client-b",
        expectedStoredBalanceDue: 900,
        expectedAuthoritativeBalanceDue: 900,
      }],
    })).rejects.toThrow(/selected tenant/);
    await expect(invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [
        { clientId: "client-a", expectedStoredBalanceDue: 1500, expectedAuthoritativeBalanceDue: 1200 },
        { clientId: "client-a", expectedStoredBalanceDue: 1500, expectedAuthoritativeBalanceDue: 1200 },
      ],
    })).rejects.toThrow(/exactly one client/);
  });

  it("denies non-admin users before reading tenant financial records", async () => {
    const { ctx } = fixture("office_operator");
    await expect(invoke(previewReconciliation, ctx, {})).rejects.toThrow(/^Forbidden/);
    await expect(invoke(applyReconciliation, ctx, {
      confirm: "RECONCILE_REVIEWED_BALANCES",
      items: [{
        clientId: "client-a",
        expectedStoredBalanceDue: 1500,
        expectedAuthoritativeBalanceDue: 1200,
      }],
    })).rejects.toThrow(/^Forbidden/);
    expect(ctx.db.query).not.toHaveBeenCalled();
  });
});
