import { describe, expect, it } from "vitest";
import { listPeriods } from "../bills";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: Record<string, never>) => Promise<unknown> };

function fixture(bills: Row[], role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    bills,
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

const invoke = (ctx: unknown) => (listPeriods as unknown as Handler)._handler(ctx, {});

describe("bounded bill-period directory", () => {
  it("counts only the active tenant's periods and sorts newest first", async () => {
    const ctx = fixture([
      { _id: "sep-a", tenantId: "tenant-a", year: 2026, month: 9 },
      { _id: "oct-a", tenantId: "tenant-a", year: 2026, month: 10 },
      { _id: "sep-b", tenantId: "tenant-a", year: 2026, month: 9 },
      { _id: "foreign", tenantId: "tenant-b", year: 2027, month: 1 },
    ]);
    await expect(invoke(ctx)).resolves.toEqual({
      available: true,
      periods: [
        { year: 2026, month: 10, count: 1 },
        { year: 2026, month: 9, count: 2 },
      ],
    });
  });

  it("returns explicit unavailable rather than partial periods above the history limit", async () => {
    const bills = Array.from({ length: 8_001 }, (_, index) => ({
      _id: `bill-${index}`,
      tenantId: "tenant-a",
      year: 2026,
      month: index % 12 + 1,
    }));
    await expect(invoke(fixture(bills))).resolves.toEqual({ available: false, periods: [] });
  });

  it("does not enumerate tenant periods for customer accounts", async () => {
    const ctx = fixture([
      { _id: "bill-a", tenantId: "tenant-a", year: 2026, month: 9 },
    ], "customer");
    await expect(invoke(ctx)).resolves.toEqual({ available: true, periods: [] });
  });
});
