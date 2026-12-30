import { describe, expect, it, vi } from "vitest";
import { listWithBillPage } from "../payments";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role = "tenant_admin", paymentOverrides?: Row[], assetCount = 0) {
  const currentUserId = role === "collector" ? "collector-a" : "user-a";
  const rows: Record<string, Row[]> = {
    users: [
      { _id: "user-a", role: role === "collector" ? "tenant_admin" : role, tenantId: "tenant-a", name: "Admin A" },
      { _id: "collector-a", role: "collector", tenantId: "tenant-a", name: "Collector A" },
      { _id: "collector-b", role: "collector", tenantId: "tenant-b", name: "Collector B" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }, { _id: "tenant-b", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", name: "Client A", family: "Family A", code: "CL-A", userId: role === "customer" ? "user-a" : undefined },
      { _id: "client-b", tenantId: "tenant-b", name: "Foreign Client", family: "Private", code: "CL-B" },
    ],
    bills: [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 4, number: 4 },
      { _id: "bill-b", tenantId: "tenant-b", clientId: "client-b", year: 2026, month: 4, number: 5 },
    ],
    payments: paymentOverrides ?? [
      { _id: "a-new", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 100, currency: "USD", status: "pending", collectedBy: "collector-a", createdAt: 5 },
      { _id: "foreign", tenantId: "tenant-b", billId: "bill-b", clientId: "client-b", amount: 200, currency: "USD", status: "pending", collectedBy: "collector-b", createdAt: 4 },
      { _id: "a-old", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 300, currency: "USD", status: "approved", collectedBy: "collector-a", createdAt: 3 },
      { _id: "a-rejected", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 400, currency: "USD", status: "rejected", collectedBy: "collector-a", createdAt: 2 },
    ],
    tvCables: Array.from({ length: assetCount }, (_, index) => ({
      _id: `cable-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      cabinetId: "cabinet-a",
    })),
    switches: Array.from({ length: assetCount }, (_, index) => ({
      _id: `switch-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      cabinetId: "cabinet-a",
    })),
  };
  const indexes: string[] = [];
  const pageSizes: number[] = [];
  const get = vi.fn(async (id: string) => Object.values(rows).flat().find((row) => row._id === id) ?? null);
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: currentUserId }) },
    db: {
      get,
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (name: string, select: (q: unknown) => unknown) => {
            indexes.push(name);
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          order: (direction: "asc" | "desc") => {
            if (table === "payments") selected.sort((a, b) => (Number(a.createdAt) - Number(b.createdAt)) * (direction === "desc" ? -1 : 1));
            return cursor;
          },
          filter: (predicate: (q: { field: (field: string) => string; eq: (field: string, value: unknown) => unknown; neq: (field: string, value: unknown) => unknown }) => unknown) => {
            const q = {
              field: (field: string) => field,
              eq: (field: string, value: unknown) => ({ field, value, op: "eq" }),
              neq: (field: string, value: unknown) => ({ field, value, op: "neq" }),
            };
            const condition = predicate(q) as { field: string; value: unknown; op: string };
            selected = selected.filter((row) => condition.op === "eq" ? row[condition.field] === condition.value : row[condition.field] !== condition.value);
            return cursor;
          },
          paginate: async ({ numItems, cursor: offset }: { numItems: number; cursor: string | null }) => {
            pageSizes.push(numItems);
            const start = Number(offset ?? 0);
            const page = selected.slice(start, start + numItems);
            const next = start + page.length;
            return { page, isDone: next >= selected.length, continueCursor: String(next) };
          },
          first: async () => selected[0] ?? null,
          collect: async () => selected,
          take: async (limit: number) => selected.slice(0, limit),
        };
        return cursor;
      },
    },
  };
  return { ctx, indexes, pageSizes, get };
}

async function invoke(ctx: unknown, args: Record<string, unknown>) {
  return (listWithBillPage as unknown as Handler)._handler(ctx, args);
}

describe("paginated collection review query", () => {
  it("returns newest tenant rows in bounded pages and excludes other tenants", async () => {
    const { ctx, indexes } = fixture();
    const first = await invoke(ctx, { paginationOpts: { numItems: 1, cursor: null } }) as {
      page: Array<{ _id: string; billYear?: number }>;
      isDone: boolean;
      continueCursor: string;
    };
    expect(first.page.map((row) => row._id)).toEqual(["a-new"]);
    expect(first.page[0]?.billYear).toBe(2026);
    expect(first.page[0]).toMatchObject({ clientName: "Client A", clientFamily: "Family A", clientCode: "CL-A" });
    expect(first.isDone).toBe(false);
    expect(indexes).toContain("by_tenant_createdAt");

    const second = await invoke(ctx, { paginationOpts: { numItems: 1, cursor: first.continueCursor } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
    };
    expect(second.page.map((row) => row._id)).toEqual(["a-old"]);
    expect(second.isDone).toBe(false);
    const third = await invoke(ctx, { paginationOpts: { numItems: 1, cursor: "2" } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
    };
    expect(third.page.map((row) => row._id)).toEqual(["a-rejected"]);
    expect(third.isDone).toBe(true);
  });

  it("pushes a status filter into the indexed tenant query", async () => {
    const { ctx, indexes } = fixture();
    const result = await invoke(ctx, {
      status: "pending",
      paginationOpts: { numItems: 10, cursor: null },
    }) as { page: Array<{ _id: string }> };
    expect(result.page.map((row) => row._id)).toEqual(["a-new"]);
    expect(indexes).toContain("by_tenant_status_createdAt");
    expect(result.page).not.toContain("foreign");
  });

  it("caps caller-requested page sizes", async () => {
    const { ctx, pageSizes } = fixture();
    await invoke(ctx, { paginationOpts: { numItems: 50_000, cursor: null } });
    expect(pageSizes).toEqual([100]);
  });

  it("limits collectors to their own tenant-scoped collection history", async () => {
    const { ctx, indexes } = fixture("collector");
    const result = await invoke(ctx, {
      paginationOpts: { numItems: 10, cursor: null },
    }) as { page: Array<{ _id: string; collectedBy: string }> };

    expect(result.page.map((row) => row._id)).toEqual([
      "a-new",
      "a-old",
      "a-rejected",
    ]);
    expect(result.page.every((row) => row.collectedBy === "collector-a")).toBe(true);
    expect(indexes).toContain("by_tenant_collector_createdAt");
  });

  it("does not let collectors select another collector's payment feed", async () => {
    const { ctx } = fixture("collector");
    await expect(invoke(ctx, {
      collectorId: "collector-b",
      paginationOpts: { numItems: 10, cursor: null },
    })).rejects.toThrow(/only view their own collections/);
  });

  it("limits customer pagination to the linked tenant client and hides rejected rows", async () => {
    const { ctx, indexes } = fixture("customer");
    const result = await invoke(ctx, { paginationOpts: { numItems: 10, cursor: null } }) as {
      page: Array<{ _id: string }>;
    };
    expect(result.page.map((row) => row._id).sort()).toEqual(["a-new", "a-old"]);
    expect(indexes).toContain("by_client_tenant_createdAt");
  });

  it("advances through rejected customer rows in bounded source pages without scanning ahead", async () => {
    const payments: Row[] = Array.from({ length: 60 }, (_, index) => ({
      _id: `rejected-${index}`, tenantId: "tenant-a", billId: "bill-a", clientId: "client-a",
      amount: 1, currency: "USD", status: "rejected", collectedBy: "collector-a", createdAt: 100 + index,
    }));
    payments.push({
      _id: "approved-old", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a",
      amount: 100, currency: "USD", status: "approved", collectedBy: "collector-a", createdAt: 1,
    });
    const { ctx, pageSizes } = fixture("customer", payments);

    const first = await invoke(ctx, { paginationOpts: { numItems: 25, cursor: null } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
      continueCursor: string;
    };
    const second = await invoke(ctx, { paginationOpts: { numItems: 25, cursor: first.continueCursor } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
      continueCursor: string;
    };
    const third = await invoke(ctx, { paginationOpts: { numItems: 25, cursor: second.continueCursor } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
    };

    expect(first.page).toEqual([]);
    expect(first.isDone).toBe(false);
    expect(second.page).toEqual([]);
    expect(second.isDone).toBe(false);
    expect(third.page.map((row) => row._id)).toEqual(["approved-old"]);
    expect(third.isDone).toBe(true);
    expect(pageSizes).toEqual([25, 25, 25]);
  });

  it("denies roles that cannot collect before reading tenant payment rows", async () => {
    const { ctx, indexes } = fixture("field_operator");
    await expect(invoke(ctx, { paginationOpts: { numItems: 10, cursor: null } })).rejects.toThrow(/Forbidden/);
    expect(indexes).toEqual([]);
  });

  it("does not reveal a foreign client's identity through an inconsistent payment link", async () => {
    const payment = {
      _id: "corrupt-link",
      tenantId: "tenant-a",
      billId: "bill-a",
      clientId: "client-b",
      amount: 100,
      currency: "USD",
      status: "pending",
      collectedBy: "collector-a",
      createdAt: 6,
    };
    const { ctx } = fixture("tenant_admin", [payment]);
    const result = await invoke(ctx, {
      paginationOpts: { numItems: 10, cursor: null },
    }) as { page: Array<Record<string, unknown>> };
    expect(result.page).toHaveLength(1);
    expect(result.page[0]).not.toHaveProperty("clientName");
    expect(result.page[0]).not.toHaveProperty("clientCode");
    expect(result.page[0]?.billYear).toBeUndefined();
  });

  it("marks zone metadata unavailable rather than scanning excessive per-client assets", async () => {
    const { ctx } = fixture("tenant_admin", undefined, 51);
    const result = await invoke(ctx, {
      paginationOpts: { numItems: 10, cursor: null },
    }) as { page: Array<Record<string, unknown>> };
    expect(result.page[0]).toMatchObject({ clientName: "Client A", clientZoneAvailable: false });
    expect(result.page[0]).not.toHaveProperty("clientZone", "North");
  });
});
