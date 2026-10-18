import { describe, expect, it } from "vitest";
import { dashboardActivity } from "../payments";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { since: number }) => Promise<unknown>;
};

function fixture(role = "tenant_admin", paymentRows?: Row[]) {
  const rows: Record<string, Row[]> = {
    users: [
      { _id: "user-a", role, tenantId: "tenant-a" },
      { _id: "collector-a", role: "collector", tenantId: "tenant-a", name: "Collector A" },
      { _id: "collector-b", role: "collector", tenantId: "tenant-a", phone: "555-B" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }],
    payments: paymentRows ?? [
      { _id: "pending-a", tenantId: "tenant-a", collectedBy: "collector-a", currency: "USD", amount: 100, status: "pending", createdAt: 500 },
      { _id: "approved-a", tenantId: "tenant-a", collectedBy: "collector-a", currency: "USD", amount: 200, status: "approved", createdAt: 400 },
      { _id: "approved-b", tenantId: "tenant-a", collectedBy: "collector-b", currency: "LBP", amount: 500, status: "approved", createdAt: 300 },
      { _id: "rejected", tenantId: "tenant-a", collectedBy: "collector-a", currency: "USD", amount: 900, status: "rejected", createdAt: 200 },
      { _id: "old", tenantId: "tenant-a", collectedBy: "collector-a", currency: "USD", amount: 50, status: "approved", createdAt: 50 },
      { _id: "foreign", tenantId: "tenant-b", collectedBy: "collector-b", currency: "USD", amount: 700, status: "approved", createdAt: 600 },
    ],
  };
  const queriedTables: string[] = [];
  const lookedUpIds: string[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => {
        lookedUpIds.push(id);
        return Object.values(rows).flat().find((row) => row._id === id) ?? null;
      },
      query: (table: string) => {
        queriedTables.push(table);
        let selected = [...(rows[table] ?? [])];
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
            };
            select(q);
            return cursor;
          },
          order: (direction: "asc" | "desc") => {
            selected.sort((a, b) =>
              (Number(a.createdAt) - Number(b.createdAt)) * (direction === "desc" ? -1 : 1),
            );
            return cursor;
          },
          take: async (limit: number) => selected.slice(0, limit),
          first: async () => selected[0] ?? null,
        };
        return cursor;
      },
    },
  };
  return { ctx, queriedTables, lookedUpIds };
}

async function invoke(ctx: unknown, since = 100) {
  return (dashboardActivity as unknown as Handler)._handler(ctx, { since });
}

describe("bounded dashboard collection activity", () => {
  it("aggregates only recent, tenant-owned, non-rejected payments by collector and currency", async () => {
    const { ctx } = fixture();
    const result = await invoke(ctx) as {
      tooMany: boolean;
      hasPending: boolean;
      byCollectorCurrency: Array<{ collectorName: string; currency: string; total: number; count: number }>;
    };
    expect(result).toEqual({
      tooMany: false,
      hasPending: true,
      byCollectorCurrency: [
        { collectedBy: "collector-b", collectorName: "555-B", currency: "LBP", total: 500, count: 1 },
        { collectedBy: "collector-a", collectorName: "Collector A", currency: "USD", total: 300, count: 2 },
      ],
    });
  });

  it("returns an explicit overflow state rather than a partial dashboard total", async () => {
    const rows = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      collectedBy: "collector-a",
      currency: "USD",
      amount: 1,
      status: "approved",
      createdAt: index + 100,
    }));
    const { ctx, lookedUpIds } = fixture("tenant_admin", rows);
    const result = await invoke(ctx) as { tooMany: boolean; hasPending: boolean; byCollectorCurrency: unknown[] };
    expect(result).toEqual({ tooMany: true, hasPending: false, byCollectorCurrency: [] });
    expect(lookedUpIds).not.toContain("collector-a");
  });

  it("rejects malformed amounts and aggregate overflow instead of displaying a false total", async () => {
    const invalid = fixture("tenant_admin", [{
      _id: "invalid",
      tenantId: "tenant-a",
      collectedBy: "collector-a",
      currency: "USD",
      amount: Number.NaN,
      status: "approved",
      createdAt: 500,
    }]);
    await expect(invoke(invalid.ctx)).rejects.toThrow(/invalid collection amount/);

    const overflow = fixture("tenant_admin", [1, 2].map((n) => ({
      _id: `overflow-${n}`,
      tenantId: "tenant-a",
      collectedBy: "collector-a",
      currency: "USD",
      amount: Number.MAX_SAFE_INTEGER,
      status: "approved",
      createdAt: 500 - n,
    })));
    await expect(invoke(overflow.ctx)).rejects.toThrow(/safe integer cents/);
  });

  it("denies roles without collection access before querying payment records", async () => {
    const { ctx, queriedTables } = fixture("office_operator");
    await expect(invoke(ctx)).rejects.toThrow(/Forbidden/);
    expect(queriedTables).not.toContain("payments");
  });
});
