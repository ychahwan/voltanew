import { describe, expect, it, vi } from "vitest";
import { list } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(options?: {
  role?: string;
  bills?: Row[];
  payments?: Row[];
  userId?: string;
  zoneStaffAssignments?: Row[];
  cabinets?: Row[];
  tvCables?: Row[];
  switches?: Row[];
}) {
  const role = options?.role ?? "tenant_admin";
  const rows: Record<string, Row[]> = {
    users: [{ _id: options?.userId ?? "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", userId: role === "customer" ? options?.userId ?? "user-a" : undefined },
      { _id: "client-c", tenantId: "tenant-a" },
    ],
    bills: options?.bills ?? [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "partial", total: 1_000, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "bill-foreign", tenantId: "tenant-b", clientId: "client-b", year: 2026, month: 5, status: "open", total: 5_000, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
    ],
    payments: options?.payments ?? [
      { _id: "approved", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 300, currency: "USD", status: "approved" },
      { _id: "pending", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 200, currency: "USD", status: "pending" },
      { _id: "rejected", tenantId: "tenant-a", billId: "bill-a", clientId: "client-a", amount: 900, currency: "USD", status: "rejected" },
    ],
    zoneStaffAssignments: options?.zoneStaffAssignments ?? [],
    cabinets: options?.cabinets ?? [],
    tvCables: options?.tvCables ?? [],
    switches: options?.switches ?? [],
  };
  const paginateSizes: number[] = [];
  const paginationOptionsSeen: Record<string, unknown>[] = [];
  const takeSizes: number[] = [];
  const indexNames: string[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: options?.userId ?? "user-a" }) },
    db: {
      get: vi.fn(async (id: string) => Object.values(rows).flat().find((row) => row._id === id) ?? null),
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (name: string, select: (q: unknown) => unknown) => {
            indexNames.push(name);
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          filter: (predicate: (q: { field: (field: string) => string; eq: (field: string, value: unknown) => unknown; neq: (field: string, value: unknown) => unknown }) => unknown) => {
            const q = {
              field: (field: string) => field,
              eq: (field: string, value: unknown) => ({ field, value, op: "eq" }),
              neq: (field: string, value: unknown) => ({ field, value, op: "neq" }),
            };
            const condition = predicate(q) as { field: string; value: unknown; op: string };
            selected = selected.filter((row) => condition.op === "eq"
              ? row[condition.field] === condition.value
              : row[condition.field] !== condition.value);
            return cursor;
          },
          paginate: async ({ numItems, cursor: offset, ...limits }: { numItems: number; cursor: string | null; [key: string]: unknown }) => {
            paginateSizes.push(numItems);
            paginationOptionsSeen.push(limits);
            const start = Number(offset ?? 0);
            const page = selected.slice(start, start + numItems);
            const next = start + page.length;
            return { page, isDone: next >= selected.length, continueCursor: String(next) };
          },
          take: async (count: number) => {
            takeSizes.push(count);
            return selected.slice(0, count);
          },
          first: async () => selected[0] ?? null,
        };
        return cursor;
      },
    },
  };
  return { ctx, paginateSizes, paginationOptionsSeen, takeSizes, indexNames };
}

async function invoke(ctx: unknown, args: Record<string, unknown> = {}) {
  return (list as unknown as Handler)._handler(ctx, {
    year: 2026,
    month: 5,
    paginationOpts: { numItems: 25, cursor: null },
    ...args,
  });
}

describe("bills.list pagination and financial enrichment", () => {
  it("scopes bills to the active tenant and keeps approved/pending totals separate", async () => {
    const { ctx, paginationOptionsSeen } = fixture();
    const result = await invoke(ctx) as { page: Array<Record<string, unknown>>; isDone: boolean };
    expect(result.isDone).toBe(true);
    expect(result.page).toHaveLength(1);
    expect(result.page[0]).toMatchObject({
      _id: "bill-a",
      paymentSummaryAvailable: true,
      paidAmount: 300,
      pendingAmount: 200,
      dueAmount: 700,
    });
    expect(paginationOptionsSeen[0]).toMatchObject({
      maximumRowsRead: 500,
      maximumBytesRead: 2 * 1024 * 1024,
    });
  });

  it("caps requested bill pages and advances by cursor", async () => {
    const bills = Array.from({ length: 130 }, (_, index) => ({
      _id: `bill-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 5,
      status: "open",
      total: 100,
      currency: "USD",
      createdAt: index,
      updatedAt: index,
      lines: [],
    }));
    const { ctx, paginateSizes } = fixture({ bills, payments: [] });
    const first = await invoke(ctx, { paginationOpts: { numItems: 100, cursor: null } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
      continueCursor: string;
    };
    expect(first.page).toHaveLength(100);
    expect(first.isDone).toBe(false);
    expect(paginateSizes).toEqual([100]);

    const second = await invoke(ctx, { paginationOpts: { numItems: 100, cursor: first.continueCursor } }) as {
      page: Array<{ _id: string }>;
      isDone: boolean;
    };
    expect(second.page).toHaveLength(30);
    expect(second.isDone).toBe(true);
    expect(paginateSizes).toEqual([100, 100]);
  });

  it("uses tenant-period-status index bounds for explicit status filters", async () => {
    const bills = [
      { _id: "open", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 100, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "partial", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "partial", total: 100, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
      { _id: "void", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "void", total: 100, currency: "USD", createdAt: 3, updatedAt: 3, lines: [] },
    ];
    const { ctx, indexNames } = fixture({ bills, payments: [] });
    const result = await invoke(ctx, { status: "open" }) as { page: Array<{ _id: string }> };
    expect(result.page.map((bill) => bill._id)).toEqual(["open"]);
    expect(indexNames).toContain("by_tenant_period_status");
  });

  it("keeps zone-assigned collector bill pages inside their assigned zone", async () => {
    const bills = [
      { _id: "bill-north", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 100, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "bill-south", tenantId: "tenant-a", clientId: "client-c", year: 2026, month: 5, status: "open", total: 100, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
    ];
    const { ctx } = fixture({
      role: "collector",
      bills,
      payments: [],
      zoneStaffAssignments: [
        { _id: "assignment-north", tenantId: "tenant-a", userId: "user-a", kind: "collector", zone: "North" },
      ],
      cabinets: [
        { _id: "cabinet-north", tenantId: "tenant-a", zone: "North" },
        { _id: "cabinet-south", tenantId: "tenant-a", zone: "South" },
      ],
      tvCables: [
        { _id: "cable-north", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cabinet-north" },
        { _id: "cable-south", tenantId: "tenant-a", clientId: "client-c", cabinetId: "cabinet-south" },
      ],
    });
    const result = await invoke(ctx) as { page: Array<{ _id: string }> };
    expect(result.page.map((bill) => bill._id)).toEqual(["bill-north"]);
  });

  it("uses client-period-status index bounds for customer status filters", async () => {
    const bills = [
      { _id: "open", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 100, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "partial", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "partial", total: 100, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
    ];
    const { ctx, indexNames } = fixture({ role: "customer", bills, payments: [] });
    const result = await invoke(ctx, { status: "partial" }) as { page: Array<{ _id: string }> };
    expect(result.page.map((bill) => bill._id)).toEqual(["partial"]);
    expect(indexNames).toContain("by_client_period_status");
  });

  it("fails closed rather than returning partial payment totals over the page budget", async () => {
    const bill = { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 9_000, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] };
    const payments = Array.from({ length: 3_501 }, (_, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      billId: "bill-a",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
    }));
    const { ctx, takeSizes } = fixture({ bills: [bill], payments });
    const result = await invoke(ctx) as { page: Array<Record<string, unknown>> };
    expect(takeSizes).toEqual([3_501]);
    expect(result.page[0]).toMatchObject({ paymentSummaryAvailable: false });
    expect(result.page[0]).not.toHaveProperty("paidAmount");
    expect(result.page[0]).not.toHaveProperty("dueAmount");
  });

  it("shares one payment-read budget across the page and marks later summaries unavailable", async () => {
    const bills = [
      { _id: "bill-first", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 9_000, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "bill-second", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 9_000, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
    ];
    const payments = Array.from({ length: 3_501 }, (_, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      billId: index < 3_500 ? "bill-first" : "bill-second",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
    }));
    const { ctx, takeSizes } = fixture({ bills, payments });
    const result = await invoke(ctx) as { page: Array<Record<string, unknown>> };
    const first = result.page.find((bill) => bill._id === "bill-first");
    const second = result.page.find((bill) => bill._id === "bill-second");
    expect(first).toMatchObject({ paymentSummaryAvailable: true, paidAmount: 3_500, dueAmount: 5_500 });
    expect(second).toMatchObject({ paymentSummaryAvailable: false });
    expect(second).not.toHaveProperty("paidAmount");
    expect(takeSizes).toEqual([3_501, 1]);
  });

  it("returns only the authenticated customer's own tenant bill history", async () => {
    const bills = [
      { _id: "own", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "open", total: 100, currency: "USD", createdAt: 1, updatedAt: 1, lines: [] },
      { _id: "void", tenantId: "tenant-a", clientId: "client-a", year: 2026, month: 5, status: "void", total: 200, currency: "USD", createdAt: 2, updatedAt: 2, lines: [] },
      { _id: "foreign", tenantId: "tenant-b", clientId: "client-a", year: 2026, month: 5, status: "open", total: 300, currency: "USD", createdAt: 3, updatedAt: 3, lines: [] },
    ];
    const { ctx } = fixture({ role: "customer", bills, payments: [] });
    const result = await invoke(ctx) as { page: Array<{ _id: string }> };
    expect(result.page.map((row) => row._id)).toEqual(["own"]);
  });
});
