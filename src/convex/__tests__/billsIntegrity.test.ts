import { describe, expect, it } from "vitest";
import {
  detail,
  deleteBill,
  get,
  listForClient,
  listForPrint,
  overdueAgeingSummary,
  overdueSummary,
  overrideStatus,
  settlePrevious,
  voidAllForPeriod,
  voidBill,
} from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as Handler)._handler(ctx, args);

function fixture(
  role = "tenant_admin",
  userTenant = "tenant-a",
  trackPaymentConcurrency = false,
) {
  const now = Date.now();
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role, tenantId: userTenant }],
    tenants: [
      { _id: "tenant-a", name: "A", archived: false },
      { _id: "tenant-b", name: "B", archived: false },
    ],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", name: "Ada", balanceDue: 0 },
      { _id: "client-b", tenantId: "tenant-b", name: "Bela", balanceDue: 0 },
      { _id: "client-c", tenantId: "tenant-a", name: "Cora", balanceDue: 0 },
    ],
    bills: [
      {
        _id: "bill-a",
        tenantId: "tenant-a",
        clientId: "client-a",
        year: 2026,
        month: 9,
        currency: "USD",
        total: 1000,
        status: "paid",
        dueDate: now - 86_400_000,
        lines: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: "bill-b",
        tenantId: "tenant-b",
        clientId: "client-b",
        year: 2026,
        month: 9,
        currency: "USD",
        total: 500,
        status: "open",
        lines: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    payments: [
      {
        _id: "settlement-a",
        tenantId: "tenant-a",
        billId: "bill-a",
        clientId: "client-a",
        amount: 1000,
        currency: "USD",
        status: "approved",
        note: "Office settlement",
        createdAt: now,
      },
    ],
    settings: [],
    events: [],
    zoneStaffAssignments: [],
    tvCables: [],
    switches: [],
    cabinets: [],
  };
  let activePaymentTakes = 0;
  let maxConcurrentPaymentTakes = 0;
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    runMutation: async () => undefined,
    db: {
      get: async (tableOrId: string, maybeId?: string) =>
        Object.values(tables)
          .flat()
          .find((row) => row._id === (maybeId ?? tableOrId)) ?? null,
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
              lt: (field: string, value: number) => {
                selected = selected.filter(
                  (row) =>
                    typeof row[field] === "number" &&
                    (row[field] as number) < value,
                );
                return q;
              },
            };
            select(q);
            return cursor;
          },
          collect: async () => selected,
          take: async (count: number) => {
            if (table === "payments" && trackPaymentConcurrency) {
              activePaymentTakes += 1;
              maxConcurrentPaymentTakes = Math.max(
                maxConcurrentPaymentTakes,
                activePaymentTakes,
              );
              await new Promise((resolve) => setTimeout(resolve, 0));
              const result = selected.slice(0, count);
              activePaymentTakes -= 1;
              return result;
            }
            return selected.slice(0, count);
          },
          order: () => cursor,
          first: async () => selected[0] ?? null,
          paginate: async ({ numItems }: { numItems: number }) => ({
            page: selected.slice(0, numItems),
            isDone: selected.length <= numItems,
            continueCursor: "next",
          }),
          unique: async () => selected[0] ?? null,
        };
        return cursor;
      },
      patch: async (
        tableOrId: string,
        idOrValue: string | Record<string, unknown>,
        maybeValue?: Record<string, unknown>,
      ) => {
        const id = typeof idOrValue === "string" ? idOrValue : tableOrId;
        const value = typeof idOrValue === "string" ? maybeValue! : idOrValue;
        const row = Object.values(tables)
          .flat()
          .find((item) => item._id === id);
        if (!row) throw new Error("Missing row");
        Object.assign(row, value);
      },
      delete: async (id: string) => {
        const table = Object.keys(tables).find((tableName) =>
          tables[tableName]?.some((row) => row._id === id),
        );
        if (table) {
          const index = tables[table].findIndex((row) => row._id === id);
          tables[table].splice(index, 1);
        }
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length + 1}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
    },
  };
  return {
    ctx,
    tables,
    maxConcurrentPaymentTakes: () => maxConcurrentPaymentTakes,
  };
}

describe("bill financial and tenant integrity", () => {
  it("rejects every direct bill mutation for archived clients", async () => {
    for (const operation of [
      [voidBill, { id: "bill-a" }],
      [deleteBill, { id: "bill-a" }],
      [overrideStatus, { id: "bill-a", status: "paid" }],
      [settlePrevious, { billId: "bill-a" }],
    ] as const) {
      const { ctx, tables } = fixture();
      tables.clients.find((client) => client._id === "client-a")!.status = "archived";
      await expect(invoke(operation[0], ctx, operation[1])).rejects.toThrow(/archived clients/i);
    }
  });
  it("does not count an existing office settlement twice when paid is applied again", async () => {
    const { ctx, tables } = fixture();
    await invoke(overrideStatus, ctx, { id: "bill-a", status: "paid" });
    expect(tables.payments).toHaveLength(1);
    expect(tables.payments[0].status).toBe("approved");
    expect(tables.clients[0].balanceDue).toBe(0);
    expect(tables.events.find((event) => event.type === "bill.status_override")?.actorId).toBe("admin");
  });

  it("rejects an oversized override payment history before changing bill or payment state", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    const payment = tables.payments[0]!;
    for (let index = 0; index < 1_000; index += 1) {
      tables.payments.push({ ...payment, _id: `override-payment-${index}` });
    }
    const paymentCount = tables.payments.length;

    await expect(
      invoke(overrideStatus, ctx, { id: "bill-a", status: "open" }),
    ).rejects.toThrow(/safe one-operation status-override limit/);
    expect(tables.bills[0].status).toBe("open");
    expect(tables.payments).toHaveLength(paymentCount);
  });

  it("limits platform-admin print lookups to the selected tenant", async () => {
    const { ctx } = fixture("platform_admin", "tenant-a");
    const result = await invoke(listForPrint, ctx, {
      ids: ["bill-a", "bill-b"],
    });
    expect((result as Row[]).map((row) => row._id)).toEqual(["bill-a"]);
  });

  it("returns tenant paper settings for bill print and defaults legacy tenants", async () => {
    const { ctx, tables } = fixture();
    const legacy = (await invoke(listForPrint, ctx, { ids: ["bill-a"] })) as Row[];
    expect(legacy[0]).toMatchObject({ receiptPaperWidthMm: 210, receiptPaperHeightMm: 98 });

    tables.settings.push({ _id: "settings-a", tenantId: "tenant-a", receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });
    const configured = (await invoke(listForPrint, ctx, { ids: ["bill-a"] })) as Row[];
    expect(configured[0]).toMatchObject({ receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });
  });

  it("fails closed instead of collecting unbounded payment history for print", async () => {
    const { ctx, tables } = fixture();
    const payment = tables.payments[0]!;
    for (let index = 0; index < 8_000; index += 1) {
      tables.payments.push({ ...payment, _id: `payment-${index}` });
    }

    await expect(
      invoke(listForPrint, ctx, { ids: ["bill-a"] }),
    ).rejects.toThrow(/safe print limit/);
  });

  it("fails closed on a bill linked to a foreign client's identity", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].clientId = "client-b";
    await expect(invoke(get, ctx, { id: "bill-a" })).resolves.toBeNull();
    await expect(invoke(detail, ctx, { id: "bill-a" })).resolves.toBeNull();
    await expect(
      invoke(listForPrint, ctx, { ids: ["bill-a"] }),
    ).resolves.toEqual([]);
  });

  it("does not display a foreign payment as money received on a local bill", async () => {
    const { ctx, tables } = fixture();
    tables.payments[0].tenantId = "tenant-b";
    await expect(invoke(detail, ctx, { id: "bill-a" })).rejects.toThrow(
      /Bill\/payment relationship/,
    );
    await expect(
      invoke(listForPrint, ctx, { ids: ["bill-a"] }),
    ).rejects.toThrow(/Bill\/payment relationship/);
  });

  it("returns approved collection and office adjustment rows separately for bill statements", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].total = 600;
    tables.payments[0].amount = 300;
    tables.payments[0].note = "Collector visit";
    tables.payments.push({
      ...tables.payments[0],
      _id: "office-adjustment-a",
      amount: 300,
      note: "Office adjustment",
      createdAt: Date.now() + 1,
    });
    tables.payments.push({
      ...tables.payments[0],
      _id: "pending-a",
      amount: 200,
      status: "pending",
    });

    const result = (await invoke(listForPrint, ctx, { ids: ["bill-a"] })) as Row[];
    expect(result[0].paidAmount).toBe(600);
    expect(result[0].dueAmount).toBe(0);
    expect(result[0].approvedPaymentCount).toBe(2);
    expect(result[0].paymentHistory).toEqual([
      expect.objectContaining({ amount: 300, source: "collection" }),
      expect.objectContaining({ amount: 300, source: "office_adjustment" }),
    ]);
  });

  it("prints tenant phone, service zone, meter details, and the client's current balance", async () => {
    const { ctx, tables } = fixture();
    tables.clients[0]!.balanceDue = 420_000;
    tables.bills[0]!.lines = [
      { key: "sw:SW-1:kwh", label: "Electricity", unitPrice: 100, quantity: 1, amount: 100 },
      { key: "internet:IN-1", label: "Internet", unitPrice: 50, quantity: 1, amount: 50 },
      { key: "tv:TV-1", label: "Dish", unitPrice: 25, quantity: 1, amount: 25 },
    ];
    tables.switches.push({ _id: "switch-a", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cabinet-a", code: "SW-1", type: "10A" });
    tables.internetCables = [{ _id: "internet-a", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cabinet-a", code: "IN-1" }];
    tables.tvCables.push({ _id: "tv-a", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cabinet-a", code: "TV-1" });
    tables.cabinets.push({ _id: "cabinet-a", tenantId: "tenant-a", name: "Box A", code: "B-1", zone: "North" });
    tables.readings = [{ _id: "reading-a", tenantId: "tenant-a", clientId: "client-a", switchId: "switch-a", year: 2026, month: 9, prevValue: 620, currValue: 669, kwh: 49 }];
    tables.settings.push({ _id: "settings-a", tenantId: "tenant-a", businessPhoneNumbers: ["+961 1 234 567"], usdToLbpRate: 89_000 });

    const [statement] = await invoke(listForPrint, ctx, { ids: ["bill-a"] }) as Row[];

    expect(statement.client).toMatchObject({ balanceDue: 420_000 });
    expect(statement.businessPhoneNumbers).toEqual(["+961 1 234 567"]);
    expect(statement.usdToLbpRate).toBe(89_000);
    expect(statement.zone).toBe("North");
    expect(statement.meters).toEqual([expect.objectContaining({ number: "SW-1", box: "Box A · B-1", amperage: "10A", previousValue: 620, currentValue: 669 })]);
  });

  it("denies cross-tenant and unauthenticated bill access", async () => {
    const platform = fixture("platform_admin", "tenant-a");
    await expect(
      invoke(listForClient, platform.ctx, { clientId: "client-b" }),
    ).resolves.toEqual([]);
    await expect(
      invoke(overrideStatus, platform.ctx, { id: "bill-b", status: "paid" }),
    ).rejects.toThrow(/wrong tenant/);
    const unauthenticated = {
      ...platform.ctx,
      auth: { getUserIdentity: async () => null },
    };
    await expect(
      invoke(listForPrint, unauthenticated, { ids: ["bill-a"] }),
    ).rejects.toThrow(/Not authenticated/);
    expect(platform.tables.payments).toHaveLength(1);
  });

  it("refuses to delete a bill linked to a client in another tenant before writing", async () => {
    const { ctx, tables } = fixture();
    tables.payments = [];
    tables.bills[0].clientId = "client-b";

    await expect(invoke(deleteBill, ctx, { id: "bill-a" })).rejects.toThrow(
      /Bill\/client relationship is inconsistent/,
    );
    expect(tables.bills.some((bill) => bill._id === "bill-a")).toBe(true);
    expect(tables.events).toHaveLength(0);
  });

  it("returns only a linked customer's printable bill and ignores malformed IDs", async () => {
    const { ctx, tables } = fixture("customer");
    tables.clients[0].userId = "admin";
    const result = await invoke(listForPrint, ctx, {
      ids: ["bill-a", "bill-b", "not-an-id"],
    });
    expect((result as Row[]).map((row) => row._id)).toEqual(["bill-a"]);
  });

  it("preserves tenant-wide bill access for collectors without zone assignments", async () => {
    const { ctx } = fixture("collector");
    const ownStatement = await invoke(listForPrint, ctx, { ids: ["bill-a"] }) as Row[];
    expect(ownStatement.map((row) => row._id)).toEqual(["bill-a"]);
    await expect(invoke(listForPrint, ctx, { ids: ["bill-b"] })).resolves.toEqual([]);
  });

  it("restricts collector bill lookups and statements to their assigned service zones", async () => {
    const { ctx, tables } = fixture("collector");
    tables.cabinets.push(
      { _id: "cabinet-north", tenantId: "tenant-a", zone: "North" },
      { _id: "cabinet-south", tenantId: "tenant-a", zone: "South" },
    );
    tables.tvCables.push(
      { _id: "cable-north", tenantId: "tenant-a", clientId: "client-a", cabinetId: "cabinet-north" },
      { _id: "cable-south", tenantId: "tenant-a", clientId: "client-c", cabinetId: "cabinet-south" },
    );
    tables.bills.push({
      ...tables.bills[0]!,
      _id: "bill-c",
      clientId: "client-c",
    });
    tables.zoneStaffAssignments.push({
      _id: "assignment-north",
      tenantId: "tenant-a",
      userId: "admin",
      kind: "collector",
      zone: "North",
    });

    await expect(invoke(listForClient, ctx, { clientId: "client-a" })).resolves.toHaveLength(1);
    await expect(invoke(listForClient, ctx, { clientId: "client-c" })).resolves.toEqual([]);
    await expect(invoke(get, ctx, { id: "bill-c" })).resolves.toBeNull();
    await expect(invoke(detail, ctx, { id: "bill-c" })).resolves.toBeNull();
    const statements = await invoke(listForPrint, ctx, { ids: ["bill-a", "bill-c"] }) as Row[];
    expect(statements.map((row) => row._id)).toEqual(["bill-a"]);
  });

  it("refuses to void a bill with a pending collection", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments[0].status = "pending";
    await expect(invoke(voidBill, ctx, { id: "bill-a" })).rejects.toThrow(
      /recorded collections/,
    );
    expect(tables.bills[0].status).toBe("open");
  });

  it("bulk void recomputes a stale client cache from remaining authoritative bills", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = [];
    tables.clients[0].balanceDue = 9_999;
    tables.bills.push({
      _id: "bill-a-older",
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 8,
      currency: "USD",
      total: 300,
      status: "open",
      createdAt: Date.now(),
    });

    await expect(
      invoke(voidAllForPeriod, ctx, { year: 2026, month: 9 }),
    ).resolves.toMatchObject({ voided: 1, skippedWithPayments: 0 });
    expect(tables.bills[0].status).toBe("void");
    expect(tables.clients[0].balanceDue).toBe(300);
    expect(
      tables.events.filter((event) => event.type === "bill.voided"),
    ).toMatchObject([{ actorId: "admin" }]);
  });

  it("rejects invalid bulk-void page sizes before changing bills", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    await expect(
      invoke(voidAllForPeriod, ctx, {
        year: 2026,
        month: 9,
        maxBills: Number.NaN,
      }),
    ).rejects.toThrow(/Invalid bulk void page size/);
    expect(tables.bills[0].status).toBe("open");
  });

  it("does not allow a smaller partial override than real approved money", async () => {
    const { ctx, tables } = fixture();
    tables.payments[0].note = "cash at office";
    await expect(
      invoke(overrideStatus, ctx, {
        id: "bill-a",
        status: "partial",
        collected: 500,
      }),
    ).rejects.toThrow(/below existing approved payments/);
    expect(tables.payments).toHaveLength(1);
  });

  it("reports overdue remaining due, excluding bills without a due date", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "partial";
    tables.payments[0].amount = 600;
    tables.bills[1].tenantId = "tenant-a";
    tables.bills[1].dueDate = undefined;
    await expect(invoke(overdueSummary, ctx, {})).resolves.toMatchObject({
      available: true,
      count: 1,
      currencies: [{ currency: "USD", count: 1, amount: 400 }],
    });
  });

  it("bounds parallel overdue payment enrichment while retaining exact ageing totals", async () => {
    const state = fixture("tenant_admin", "tenant-a", true);
    const now = Date.now();
    state.tables.bills = Array.from({ length: 8 }, (_, index) => ({
      _id: `overdue-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 9,
      currency: "USD",
      total: 1_000,
      status: "open",
      dueDate: now - 86_400_000,
      lines: [],
      createdAt: now,
      updatedAt: now,
    }));
    state.tables.payments = state.tables.bills.map((bill, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      billId: bill._id,
      clientId: "client-a",
      amount: 100,
      currency: "USD",
      method: "cash",
      status: "approved",
      createdAt: now,
    }));

    const result = (await invoke(overdueSummary, state.ctx, {})) as {
      available: boolean;
      count: number;
      currencies: Array<{ currency: string; count: number; amount: number }>;
    };
    expect(result).toMatchObject({
      available: true,
      count: 8,
      currencies: [{ currency: "USD", count: 8, amount: 7_200 }],
    });
    expect(state.maxConcurrentPaymentTakes()).toBe(4);
  });

  it("keeps overdue totals in their original bill currencies", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "partial";
    tables.payments[0].amount = 600;
    tables.bills[1].tenantId = "tenant-a";
    tables.bills[1].status = "open";
    tables.bills[1].currency = "LBP";
    tables.bills[1].dueDate = Date.now() - 86_400_000;
    const result = (await invoke(overdueAgeingSummary, ctx, {})) as {
      available: boolean;
      count: number;
      currencies: Array<{ currency: string; count: number; amount: number }>;
    };
    expect(result.available).toBe(true);
    expect(result.count).toBe(2);
    expect(
      result.currencies.map(({ currency, count, amount }) => ({
        currency,
        count,
        amount,
      })),
    ).toEqual([
      { currency: "USD", count: 1, amount: 400 },
      { currency: "LBP", count: 1, amount: 500 },
    ]);
  });

  it("returns no partial ageing result when overdue bill history exceeds its bound", async () => {
    const { ctx, tables } = fixture();
    tables.bills = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `overdue-${index}`,
      tenantId: "tenant-a",
      clientId: "client-a",
      year: 2026,
      month: 9,
      currency: "USD",
      total: 1_000,
      status: "open",
      dueDate: Date.now() - 86_400_000,
      lines: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }));
    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toEqual({
      available: false,
      count: 0,
      currencies: [],
      reason: "rollup_required",
    });
  });

  it("returns no partial ageing result when linked payment history exceeds its bound", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = Array.from({ length: 3_001 }, (_, index) => ({
      _id: `payment-${index}`,
      tenantId: "tenant-a",
      billId: "bill-a",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
      createdAt: Date.now(),
    }));
    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toEqual({
      available: false,
      count: 0,
      currencies: [],
      reason: "rollup_required",
    });
  });

  it("does not let unrelated tenant payment history hide a small overdue summary", async () => {
    const { ctx, tables } = fixture();
    tables.bills[0].status = "open";
    tables.payments = Array.from({ length: 1_501 }, (_, index) => ({
      _id: `unrelated-payment-${index}`,
      tenantId: "tenant-a",
      billId: "another-bill",
      clientId: "client-a",
      amount: 1,
      currency: "USD",
      status: "approved",
      createdAt: Date.now(),
    }));

    await expect(invoke(overdueAgeingSummary, ctx, {})).resolves.toMatchObject({
      available: true,
      count: 1,
      currencies: [{ currency: "USD", amount: 1_000 }],
    });
  });
});
