import { describe, expect, it, vi } from "vitest";
import { list, listWithBill, pendingForBill, reject, totalsByCurrency } from "../payments";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role = "tenant_admin") {
  const indexedPaymentFilters: Array<Array<[string, unknown]>> = [];
  const indexedBillStatusFilters: Array<Array<[string, unknown]>> = [];
  const rows: Record<string, Record<string, unknown>[]> = {
    users: [
      { _id: "user-a", role, tenantId: "tenant-a" },
      { _id: "collector-a", role: "collector", tenantId: "tenant-a", name: "Collector A" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", userId: role === "customer" ? "user-a" : undefined },
      { _id: "client-other", tenantId: "tenant-a", userId: "other-customer" },
      { _id: "client-b", tenantId: "tenant-b", userId: "other-user" },
    ],
    bills: [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, number: 15, currency: "USD", total: 1_000 },
      { _id: "bill-b", tenantId: "tenant-b", clientId: "client-b", year: 2026, month: 6, number: 1 },
    ],
    payments: [
      { _id: "payment-a", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 100, currency: "USD", status: "approved", collectedBy: "collector-a", createdAt: 3 },
      { _id: "payment-pending", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 50, currency: "USD", status: "pending", collectedBy: "collector-a", createdAt: 2 },
      { _id: "payment-rejected", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 25, currency: "USD", status: "rejected", collectedBy: "collector-a", createdAt: 1 },
      { _id: "payment-other-client", tenantId: "tenant-a", billId: "bill-a", clientId: "client-other", amount: 75, currency: "LBP", status: "approved", collectedBy: "collector-a", createdAt: 4 },
      { _id: "payment-b", tenantId: "tenant-b", billId: "bill-b", clientId: "client-b", amount: 900, currency: "USD", status: "approved", collectedBy: "other-user", createdAt: 5 },
    ],
    tvCables: [],
    switches: [],
    events: [],
  };
  const get = vi.fn(async (id: string) =>
    Object.values(rows).flat().find((row) => row._id === id) ?? null,
  );
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (index: string, select: (q: unknown) => unknown) => {
            const filters: Array<[string, unknown]> = [];
            if (table === "payments" && index === "by_tenant_status") indexedPaymentFilters.push(filters);
            if (table === "payments" && index === "by_bill_status") indexedBillStatusFilters.push(filters);
            const q = {
              eq: (field: string, value: unknown) => {
                filters.push([field, value]);
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
          take: async (count: number) => selected.slice(0, count),
          first: async () => selected[0] ?? null,
        };
        return cursor;
      },
      patch: vi.fn(async (id: string, patch: Record<string, unknown>) => {
        const row = Object.values(rows).flat().find((item) => item._id === id);
        if (row) Object.assign(row, patch);
      }),
      insert: vi.fn(async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-new`;
        rows[table].push({ ...value, _id: id });
        return id;
      }),
    },
  };
  return { ctx, rows, get, indexedPaymentFilters, indexedBillStatusFilters };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) {
  return (fn as Handler)._handler(ctx, args);
}

describe("payment query authorization and tenant isolation", () => {
  it.each(["office_operator", "field_operator", "unknown_role"])(
    "denies %s access to tenant-wide collection records and totals",
    async (role) => {
      const { ctx, indexedPaymentFilters } = fixture(role);
      await expect(invoke(list, ctx)).rejects.toThrow(/Forbidden/);
      await expect(invoke(listWithBill, ctx)).rejects.toThrow(/Forbidden/);
      await expect(invoke(totalsByCurrency, ctx)).rejects.toThrow(/Forbidden/);
      expect(indexedPaymentFilters).toEqual([]);
    },
  );

  it("limits staff payment results to the caller tenant", async () => {
    const { ctx } = fixture("collector");
    const paymentRows = await invoke(list, ctx) as Array<{ _id: string }>;
    const enrichedRows = await invoke(listWithBill, ctx) as Array<{ _id: string; billYear?: number }>;
    const totals = await invoke(totalsByCurrency, ctx) as {
      available: boolean;
      totals: Array<{ currency: string; approved: number; pending: number; total: number }>;
    };

    expect(paymentRows.map((row) => row._id)).not.toContain("payment-b");
    expect(enrichedRows.map((row) => row._id)).not.toContain("payment-b");
    expect(enrichedRows.find((row) => row._id === "payment-a")?.billYear).toBe(2026);
    expect(totals).toEqual({ available: true, totals: [
      { currency: "USD", approved: 100, pending: 50, total: 150 },
      { currency: "LBP", approved: 75, pending: 0, total: 75 },
    ] });
  });

  it("returns only the selected bill's pending rows to an approving admin through the composite index", async () => {
    const { ctx, indexedBillStatusFilters } = fixture("tenant_admin");
    await expect(invoke(pendingForBill, ctx, { billId: "bill-a" })).resolves.toEqual({
      available: true,
      payments: [{ _id: "payment-pending", amount: 50, currency: "USD" }],
    });
    expect(indexedBillStatusFilters).toEqual([[ ["billId", "bill-a"], ["status", "pending"] ]]);
  });

  it("returns no pending rows for a bill owned by another tenant", async () => {
    const { ctx, indexedBillStatusFilters } = fixture("tenant_admin");
    await expect(invoke(pendingForBill, ctx, { billId: "bill-b" })).resolves.toEqual({
      available: true,
      payments: [],
    });
    expect(indexedBillStatusFilters).toEqual([]);
  });

  it.each(["collector", "office_operator", "field_operator"])(
    "denies %s from reading admin-only pending approvals for a bill",
    async (role) => {
      const { ctx, get, indexedBillStatusFilters } = fixture(role);
      await expect(invoke(pendingForBill, ctx, { billId: "bill-a" })).rejects.toThrow(/Forbidden/);
      expect(get).not.toHaveBeenCalledWith("bill-a");
      expect(indexedBillStatusFilters).toEqual([]);
    },
  );

  it("fails closed on malformed or oversized pending bill history", async () => {
    const { ctx, rows } = fixture("tenant_admin");
    for (let index = 0; index < 101; index++) {
      rows.payments.push({
        _id: `pending-${index}`, tenantId: "tenant-a", billId: "bill-a", clientId: "client-a",
        amount: 1, currency: "USD", status: "pending", collectedBy: "collector-a", createdAt: index,
      });
    }
    await expect(invoke(pendingForBill, ctx, { billId: "bill-a" })).resolves.toEqual({
      available: false,
      payments: [],
    });

    rows.payments.splice(3);
    const pending = rows.payments.find((payment) => payment._id === "payment-pending");
    if (!pending) throw new Error("Missing test payment");
    pending.clientId = "client-other";
    await expect(invoke(pendingForBill, ctx, { billId: "bill-a" })).resolves.toEqual({
      available: false,
      payments: [],
    });
  });

  it("limits customer payment reads to their linked client and hides rejected payments", async () => {
    const { ctx } = fixture("customer");
    const paymentRows = await invoke(list, ctx) as Array<{ _id: string }>;
    const enrichedRows = await invoke(listWithBill, ctx) as Array<{ _id: string }>;

    expect(paymentRows.map((row) => row._id).sort()).toEqual(["payment-a", "payment-pending"]);
    expect(enrichedRows.map((row) => row._id).sort()).toEqual(["payment-a", "payment-pending"]);
    expect((await invoke(list, ctx, { status: "pending" }) as Array<{ _id: string }>).map((row) => row._id)).toEqual(["payment-pending"]);
    expect((await invoke(listWithBill, ctx, { status: "pending" }) as Array<{ _id: string }>).map((row) => row._id)).toEqual(["payment-pending"]);
    await expect(invoke(list, ctx, { status: "rejected" })).resolves.toEqual([]);
    await expect(invoke(totalsByCurrency, ctx)).resolves.toEqual({ available: true, totals: [] });
  });

  it("pushes staff status filters into the tenant/status index before enrichment", async () => {
    const { ctx, indexedPaymentFilters } = fixture("collector");
    const plain = await invoke(list, ctx, { status: "pending" }) as Array<{ _id: string }>;
    const enriched = await invoke(listWithBill, ctx, { status: "pending" }) as Array<{ _id: string }>;
    expect(plain.map((row) => row._id)).toEqual(["payment-pending"]);
    expect(enriched.map((row) => row._id)).toEqual(["payment-pending"]);
    expect(indexedPaymentFilters).toEqual([
      [["tenantId", "tenant-a"], ["status", "pending"]],
      [["tenantId", "tenant-a"], ["status", "pending"]],
    ]);
  });

  it("does not include rejected rows in totals and fails closed on invalid or overflowing cents", async () => {
    const { ctx, rows, indexedPaymentFilters } = fixture();
    const rejected = rows.payments.find((row) => row._id === "payment-rejected");
    if (!rejected) throw new Error("Missing test payment");
    rejected.amount = Number.NaN;
    await expect(invoke(totalsByCurrency, ctx)).resolves.toEqual({ available: true, totals: [
      { currency: "USD", approved: 100, pending: 50, total: 150 },
      { currency: "LBP", approved: 75, pending: 0, total: 75 },
    ] });
    expect(indexedPaymentFilters).toEqual([
      [["tenantId", "tenant-a"], ["status", "pending"]],
      [["tenantId", "tenant-a"], ["status", "approved"]],
    ]);

    const approved = rows.payments.find((row) => row._id === "payment-a");
    if (!approved) throw new Error("Missing test payment");
    for (const invalid of [1.5, -1, Number.POSITIVE_INFINITY]) {
      approved.amount = invalid;
      await expect(invoke(totalsByCurrency, ctx)).rejects.toThrow(/invalid amount/);
    }

    approved.amount = Number.MAX_SAFE_INTEGER;
    await expect(invoke(totalsByCurrency, ctx)).rejects.toThrow(/safe integer cents/);
  });

  it("returns an explicit unavailable state instead of scanning unbounded payment history", async () => {
    const { ctx, rows, indexedPaymentFilters } = fixture();
    for (let index = 0; index < 8_001; index++) {
      rows.payments.push({
        _id: `history-${index}`,
        tenantId: "tenant-a",
        billId: "bill-a",
        clientId: "client-a",
        amount: 1,
        currency: "USD",
        status: "approved",
        collectedBy: "collector-a",
        createdAt: index,
      });
    }
    await expect(invoke(totalsByCurrency, ctx)).resolves.toEqual({ available: false, totals: [] });
    expect(indexedPaymentFilters).toEqual([
      [["tenantId", "tenant-a"], ["status", "pending"]],
      [["tenantId", "tenant-a"], ["status", "approved"]],
    ]);
  });

  it("denies collectors and foreign-tenant admins from rejecting a payment", async () => {
    const collector = fixture("collector");
    await expect(invoke(reject, collector.ctx, { id: "payment-a" })).rejects.toThrow(/Forbidden/);
    expect(collector.get).not.toHaveBeenCalledWith("payment-a");

    const admin = fixture("tenant_admin");
    await expect(invoke(reject, admin.ctx, { id: "payment-b" })).rejects.toThrow(/wrong tenant/);
    expect(admin.rows.payments.find((row) => row._id === "payment-b")?.status).toBe("approved");
  });

  it("rejects only pending rows and records the reviewer and audit event", async () => {
    const { ctx, rows } = fixture();
    await invoke(reject, ctx, { id: "payment-pending", reason: "Receipt mismatch" });

    const payment = rows.payments.find((row) => row._id === "payment-pending");
    expect(payment).toMatchObject({
      status: "rejected",
      reviewedBy: "user-a",
      note: "Receipt mismatch",
    });
    expect(rows.events).toHaveLength(1);
    await expect(invoke(reject, ctx, { id: "payment-pending" })).rejects.toThrow(/already rejected/);
    expect(rows.events).toHaveLength(1);
  });
});
