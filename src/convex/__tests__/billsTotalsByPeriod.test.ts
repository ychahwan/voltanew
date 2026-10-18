import { describe, expect, it } from "vitest";
import { totalsByPeriod } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { year: number; month: number }) => Promise<unknown>;
};

function fixture(billRows: Row[], role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    bills: billRows,
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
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
        };
        return cursor;
      },
    },
  };
  return ctx;
}

const invoke = (ctx: unknown, year = 2026, month = 9) =>
  (totalsByPeriod as unknown as Handler)._handler(ctx, { year, month });

describe("billing-period totals", () => {
  it("keeps historical currencies separate and excludes void bills", async () => {
    const ctx = fixture([
      { _id: "usd-open", tenantId: "tenant-a", year: 2026, month: 9, currency: "USD", total: 1_000, status: "open" },
      { _id: "usd-paid", tenantId: "tenant-a", year: 2026, month: 9, currency: "USD", total: 500, status: "paid" },
      { _id: "lbp-partial", tenantId: "tenant-a", year: 2026, month: 9, currency: "LBP", total: 20_000, status: "partial" },
      { _id: "void", tenantId: "tenant-a", year: 2026, month: 9, currency: "LBP", total: 5_000, status: "void" },
      { _id: "foreign", tenantId: "tenant-b", year: 2026, month: 9, currency: "USD", total: 9_000, status: "open" },
    ]);

    await expect(invoke(ctx)).resolves.toEqual({
      available: true,
      totals: [
        { currency: "LBP", total: 20_000, open: 0, paid: 0, count: 1 },
        { currency: "USD", total: 1_500, open: 1_000, paid: 500, count: 2 },
      ],
    });
  });

  it("returns no partial totals above the bounded period history", async () => {
    const rows = Array.from({ length: 8_001 }, (_, index) => ({
      _id: `bill-${index}`,
      tenantId: "tenant-a",
      year: 2026,
      month: 9,
      currency: "USD",
      total: 1,
      status: "open",
    }));
    await expect(invoke(fixture(rows))).resolves.toEqual({ available: false, totals: [] });
  });

  it("fails closed for invalid bill amounts", async () => {
    const ctx = fixture([
      { _id: "bad", tenantId: "tenant-a", year: 2026, month: 9, currency: "USD", total: 1.5, status: "open" },
    ]);
    await expect(invoke(ctx)).rejects.toThrow(/invalid amount/);
  });
});
