import { describe, expect, it } from "vitest";
import { clearHistory } from "../cabinets";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { id: string }) => Promise<{ removed: number }>;
};

function fixture(options?: { role?: string; cables?: Row[]; switches?: Row[]; events?: Row[] }) {
  const rows: Record<string, Row[]> = {
    users: [{ _id: "admin", role: options?.role ?? "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    cabinets: [{ _id: "cabinet-a", tenantId: "tenant-a", code: "CAB-A" }],
    tvCables: options?.cables ?? [],
    switches: options?.switches ?? [],
    events: options?.events ?? [],
  };
  const deleted: string[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    db: {
      normalizeId: (table: string, id: string) => table === "cabinets" && rows.cabinets.some((row) => row._id === id) ? id : null,
      get: async (id: string) => Object.values(rows).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(rows[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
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
      delete: async (id: string) => {
        deleted.push(id);
        rows.events = rows.events.filter((row) => row._id !== id);
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-audit`;
        rows[table].push({ ...value, _id: id });
        return id;
      },
    },
  };
  return { ctx, rows, deleted };
}

const invoke = (ctx: unknown) => (clearHistory as unknown as Handler)._handler(ctx, { id: "cabinet-a" });

describe("cabinet history clearing safety", () => {
  it("preflights the full bounded history before deleting any event", async () => {
    const events = Array.from({ length: 5_001 }, (_, index) => ({
      _id: `event-${index}`, tenantId: "tenant-a", entity: "cabinets", entityId: "cabinet-a",
    }));
    const { ctx, rows, deleted } = fixture({ events });

    await expect(invoke(ctx)).rejects.toThrow(/safe one-operation clear limit/);
    expect(deleted).toEqual([]);
    expect(rows.events).toHaveLength(5_001);
  });

  it("scopes events by tenant and rejects a cross-tenant asset reached through a corrupt link", async () => {
    const { ctx: foreignEventCtx, rows: foreignEventRows, deleted: foreignEventDeletes } = fixture({
      events: [{ _id: "foreign-event", tenantId: "tenant-b", entity: "cabinets", entityId: "cabinet-a" }],
    });
    await expect(invoke(foreignEventCtx)).resolves.toEqual({ removed: 0 });
    expect(foreignEventDeletes).toEqual([]);
    expect(foreignEventRows.events).toContainEqual(expect.objectContaining({
      _id: "foreign-event",
      tenantId: "tenant-b",
    }));

    const { ctx: foreignAssetCtx, deleted: foreignAssetDeletes } = fixture({
      cables: [{ _id: "foreign-cable", tenantId: "tenant-b", cabinetId: "cabinet-a" }],
    });
    await expect(invoke(foreignAssetCtx)).rejects.toThrow(/cross-tenant asset/);
    expect(foreignAssetDeletes).toEqual([]);
  });

  it("clears a small authorized same-tenant timeline and appends its audit event", async () => {
    const { ctx, rows, deleted } = fixture({
      events: [{ _id: "event-local", tenantId: "tenant-a", entity: "cabinets", entityId: "cabinet-a" }],
    });

    await expect(invoke(ctx)).resolves.toEqual({ removed: 1 });
    expect(deleted).toEqual(["event-local"]);
    expect(rows.events).toHaveLength(1);
    expect(rows.events[0]).toMatchObject({ type: "cabinet.history_cleared", tenantId: "tenant-a" });
  });
});
