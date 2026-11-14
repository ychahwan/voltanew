import { describe, expect, it, vi } from "vitest";
import {
  listCollect,
  collectScope,
  MAX_COLLECTOR_BILLS_PER_STATUS,
  MAX_COLLECTOR_PAGE_PAYMENT_ROWS,
} from "../bills";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

/**
 * Fixture mirroring the in-memory db harness used by paymentsAuthorization.
 * Network topology drives zone membership: cables/switches connect each
 * client to cabinets; only cabinets in "North" are linked to client-a, so a
 * collector assigned to North may collect bill-a but never bill-b/due.
 */
function fixture(role = "collector", userId = "user-a") {
  const rows: Record<string, Record<string, unknown>[]> = {
    users: [
      { _id: "user-a", role, tenantId: "tenant-a" },
      { _id: "collector-north", role: "collector", tenantId: "tenant-a" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", code: "CL-000001", name: "Ahmad", family: "Salem", phone: "03123456", status: "active", address: "x" },
      { _id: "client-b", tenantId: "tenant-a", code: "CL-000002", name: "Sara", family: "Karam", phone: "03777777", status: "active", address: "x" },
    ],
    cabinets: [
      { _id: "cab-north", tenantId: "tenant-a", zone: "North", code: "TV-0001", kind: "tv" },
      { _id: "cab-south", tenantId: "tenant-a", zone: "South", code: "TV-0002", kind: "tv" },
    ],
    tvCables: [
      { _id: "cable-a", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cab-north" },
      { _id: "cable-b", tenantId: "tenant-a", clientId: "client-b", cabinetId: "cab-south" },
    ],
    switches: [],
    bills: [
      // client-a (North): one open + one partial bill
      { _id: "bill-a1", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", number: 10, currency: "USD", total: 1000, createdAt: 1, updatedAt: 1 },
      { _id: "bill-a2", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "partial", number: 11, currency: "USD", total: 2000, createdAt: 2, updatedAt: 2 },
      // client-b (South): outside a North collector's scope
      { _id: "bill-b1", tenantId: "tenant-a", clientId: "client-b", year: 2026, month: 5, status: "open", number: 12, currency: "USD", total: 3000, createdAt: 3, updatedAt: 3 },
      // paid + void rows of the period must never appear on the worklist
      { _id: "bill-a3", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "paid", number: 13, currency: "USD", total: 4000, createdAt: 4, updatedAt: 4 },
      { _id: "bill-a4", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "void", number: 14, currency: "USD", total: 5000, createdAt: 5, updatedAt: 5 },
      // other tenant: never visible from tenant-a
      { _id: "bill-x", tenantId: "tenant-b", clientId: "client-x", year: 2026, month: 5, status: "open", number: 1, currency: "USD", total: 999, createdAt: 9, updatedAt: 9 },
    ],
    payments: [],
    zoneStaffAssignments: [
      { _id: "za-1", tenantId: "tenant-a", userId: "collector-north", zone: "North", kind: "collector" },
      { _id: "za-2", tenantId: "tenant-b", userId: "collector-north", zone: "Elsewhere", kind: "collector" },
    ],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: userId }) },
    db: {
      get: vi.fn(async (id: string) =>
        Object.values(rows).flat().find((row) => row._id === id) ?? null,
      ),
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          withSearchIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              search: (field: string, value: string) => {
                selected = selected.filter((row) =>
                  String(row[field] ?? "").toLowerCase().includes(value.toLowerCase()),
                );
                return q;
              },
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          order: () => {
            selected.sort((left, right) =>
              String(left.status).localeCompare(String(right.status)) ||
              Number(left.createdAt ?? 0) - Number(right.createdAt ?? 0),
            );
            return cursor;
          },
          collect: async () => selected,
          take: async (count: number) => selected.slice(0, count),
          first: async () => selected[0] ?? null,
          paginate: async (options: { numItems: number; cursor: string | null }) => {
            const start = Math.max(0, Number.parseInt(options.cursor ?? "0", 10) || 0);
            const page = selected.slice(start, start + options.numItems);
            const end = start + page.length;
            return {
              page,
              isDone: end >= selected.length,
              continueCursor: String(end),
            };
          },
        };
        return cursor;
      },
    },
  };
  return { ctx, rows };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) {
  return (fn as Handler)._handler(ctx, {
    year: 2026,
    month: 5,
    paginationOpts: { numItems: 10, cursor: "0" },
    ...args,
  });
}

type Result = {
  available?: boolean;
  page: Array<{ _id: string; dueAmount: number; client: { name: string } | null; zone?: string }>;
  isDone: boolean;
  continueCursor: string;
  total: number | null;
  zones: string[];
};

describe("bills.listCollect — collector worklist", () => {
  it("scopes a zone-assigned collector to open/partial bills in their own zones", async () => {
    const { ctx } = fixture("collector", "collector-north");
    const result = await invoke(listCollect, ctx) as Result;
    expect(result.zones).toEqual(["North"]);
    expect(result.page.map((row) => row._id)).toEqual(["bill-a1", "bill-a2"]);
    expect(result.total).toBeNull();
    expect(result.isDone).toBe(true);
    expect(result.page[0].zone).toBe("North");
    expect(result.page[0].client?.name).toBe("Ahmad");
  });

  it("resolves a shared client's identity and zone once per collection page", async () => {
    const { ctx } = fixture("collector", "collector-north");

    const result = await invoke(listCollect, ctx) as Result;

    expect(result.page.map((row) => row._id)).toEqual(["bill-a1", "bill-a2"]);
    expect(ctx.db.get.mock.calls.filter(([id]) => id === "client-a")).toHaveLength(1);
    // Zone resolution and the client connection preview each verify this
    // cabinet relationship; the page still fetches client identity once.
    expect(ctx.db.get.mock.calls.filter(([id]) => id === "cab-north")).toHaveLength(2);
  });

  it("shows the whole tenant to staff without zone assignments", async () => {
    const { ctx } = fixture("tenant_admin", "user-a");
    const result = await invoke(listCollect, ctx) as Result;
    expect(result.zones).toEqual([]);
    expect(result.page.map((row) => row._id)).toEqual(["bill-a1", "bill-b1", "bill-a2"]);
  });

  it("rejects customers", async () => {
    const { ctx } = fixture("customer", "user-a");
    await expect(invoke(listCollect, ctx)).rejects.toThrow(/Forbidden/);
  });

  it.each(["office_operator", "field_operator"])("denies %s access to the collector worklist", async (role) => {
    const { ctx } = fixture(role, "user-a");
    await expect(invoke(listCollect, ctx)).rejects.toThrow(/Forbidden/);
    await expect(invoke(collectScope, ctx)).rejects.toThrow(/Forbidden/);
  });

  it("filters by client name, family, and phone parts", async () => {
    const { ctx } = fixture("collector", "collector-north");
    const named = await invoke(listCollect, ctx, { q: "ahmad" }) as Result;
    expect(named.page.map((r) => r._id))
      .toEqual(["bill-a1", "bill-a2"]);
    await expect(invoke(collectScope, ctx, { q: "ahmad" })).resolves.toEqual({
      available: true,
      zones: ["North"],
      total: 2,
    });
    expect(((await invoke(listCollect, ctx, { q: "salem" })) as Result).page.map((r) => r._id))
      .toEqual(["bill-a1", "bill-a2"]);
    expect(((await invoke(listCollect, ctx, { q: "03123456" })) as Result).page.map((r) => r._id))
      .toEqual(["bill-a1", "bill-a2"]);
    // Search cannot widen the zone scope.
    expect(((await invoke(listCollect, ctx, { q: "sara" })) as Result).page).toEqual([]);
  });

  it("paginates the indexed period range and filters settled bill states", async () => {
    const { ctx } = fixture("tenant_admin", "user-a");
    const first = await invoke(listCollect, ctx, {
      paginationOpts: { numItems: 2, cursor: "0" },
    }) as Result;
    expect(first.page.map((r) => r._id)).toEqual(["bill-a1", "bill-b1"]);
    expect(first.isDone).toBe(false);
    expect(first.total).toBeNull();

    const second = await invoke(listCollect, ctx, {
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    }) as Result;
    expect(second.page.map((r) => r._id)).toEqual(["bill-a2"]);
    expect(second.isDone).toBe(false);
    expect(second.total).toBeNull();

    const third = await invoke(listCollect, ctx, {
      paginationOpts: { numItems: 2, cursor: second.continueCursor },
    }) as Result;
    expect(third.page).toEqual([]);
    expect(third.isDone).toBe(true);
  });

  it("carries live payment state into dueAmount for page rows", async () => {
    const { ctx, rows } = fixture("collector", "collector-north");
    rows.payments.push(
      { _id: "pay-1", tenantId: "tenant-a", billId: "bill-a1", clientId: "client-a", amount: 400, currency: "USD", status: "approved" },
      { _id: "pay-2", tenantId: "tenant-a", billId: "bill-a1", clientId: "client-a", amount: 100, currency: "USD", status: "pending" },
    );
    const result = await invoke(listCollect, ctx) as Result;
    const a1 = result.page.find((row) => row._id === "bill-a1");
    expect(a1?.dueAmount).toBe(500); // 1000 − 400 approved − 100 pending
  });

  it("continues through periods exceeding the old per-status candidate cap", async () => {
    const { ctx, rows } = fixture("tenant_admin", "user-a");
    rows.bills.push(...Array.from({ length: MAX_COLLECTOR_BILLS_PER_STATUS + 1 }, (_, index) => ({
      _id: `open-${index}`, tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5,
      status: "open", number: 100 + index, currency: "USD", total: 100, createdAt: index, updatedAt: index,
    })));

    const result = await invoke(listCollect, ctx) as Result;
    expect(result.available).toBe(true);
    expect(result.page).toHaveLength(10);
    expect(result.isDone).toBe(false);
    await expect(invoke(collectScope, ctx)).resolves.toEqual({ available: false, zones: [] });
  });

  it("fails closed when a client's indexed service topology exceeds the authorization bound", async () => {
    const { ctx, rows } = fixture("collector", "collector-north");
    rows.tvCables.push(...Array.from({ length: 101 }, (_, index) => ({
      _id: `cable-${index}`, tenantId: "tenant-a", clientId: "client-a", cabinetId: "cab-north",
    })));

    await expect(invoke(listCollect, ctx)).rejects.toThrow(/service topology exceeds the safe collector authorization limit/);
    await expect(invoke(collectScope, ctx)).resolves.toEqual({
      available: true,
      zones: ["North"],
      total: null,
    });
  });

  it("fails closed for ambiguous collector search when candidate topology is over the per-client limit", async () => {
    const { ctx, rows } = fixture("collector", "collector-north");
    rows.tvCables.push(...Array.from({ length: 100 }, (_, index) => ({
      _id: `extra-cable-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      cabinetId: "cab-north",
    })));

    await expect(invoke(collectScope, ctx, { q: "s" })).resolves.toEqual({
      available: false,
      zones: ["North"],
    });
    const result = await invoke(listCollect, ctx, { q: "s" }) as Result;
    expect(result.available).toBe(false);
    expect(result.page).toEqual([]);
  });

  it("fails closed instead of returning a partial page when its payment-read budget is exceeded", async () => {
    const { ctx, rows } = fixture("tenant_admin", "user-a");
    rows.payments.push(...Array.from({ length: MAX_COLLECTOR_PAGE_PAYMENT_ROWS + 1 }, (_, index) => ({
      _id: `pay-${index}`, tenantId: "tenant-a", billId: "bill-a1", clientId: "client-a",
      amount: 1, currency: "USD", status: "approved",
    })));

    const result = await invoke(listCollect, ctx) as Result;
    expect(result.available).toBe(false);
    expect(result.page).toEqual([]);
  });

  it("fails closed when a visible bill is linked to a client from another tenant", async () => {
    const { ctx, rows } = fixture("tenant_admin", "user-a");
    rows.clients[0].tenantId = "tenant-b";

    const result = await invoke(listCollect, ctx) as Result;
    expect(result.available).toBe(false);
    expect(result.page).toEqual([]);
  });
});
