import { describe, expect, it, vi } from "vitest";
import { TENANT_TABLES, stats } from "../tenantAdmin";

type Handler = { _handler: (ctx: unknown, args: { tenantId: string }) => Promise<unknown> };
type Row = Record<string, unknown> & { _id: string };

function fixture(callerRole = "platform_admin") {
  const tables: Record<string, Row[]> = { users: [], tenants: [] };
  for (const { table } of TENANT_TABLES) tables[table] ??= [];
  tables.tenants.push({ _id: "tenant-a", name: "Tenant A", createdAt: 1 });
  tables.users.push(
    { _id: "admin", tenantId: "tenant-a", role: "platform_admin" },
    { _id: "member", tenantId: "tenant-a", role: "tenant_admin" },
  );
  tables.clients = Array.from({ length: 501 }, (_, index) => ({
    _id: `client-${index}`,
    tenantId: "tenant-a",
  }));
  tables.bills = [
    { _id: "bill-1", tenantId: "tenant-a" },
    { _id: "bill-2", tenantId: "tenant-a" },
  ];
  tables.notifications = Array.from({ length: 3 }, (_, index) => ({
    _id: `notification-${index}`,
    tenantId: "tenant-a",
  }));

  const collect = vi.fn(async () => []);
  const take = vi.fn(async (limit: number, rows: Row[]) => rows.slice(0, limit));
  const query = vi.fn((table: string) => {
    let rows = [...(tables[table] ?? [])];
    const cursor = {
      withIndex: (index: string, select: (q: unknown) => unknown) => {
        const config = TENANT_TABLES.find((entry) => entry.table === table);
        if (table !== "users") expect(index).toBe(config?.index ?? "by_tenant");
        const q = {
          eq: (field: string, value: unknown) => {
            rows = rows.filter((row) => row[field] === value);
            return q;
          },
        };
        select(q);
        return cursor;
      },
      take: (limit: number) => take(limit, rows),
      collect,
    };
    return cursor;
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "platform" }) },
    db: {
      get: async (id: string) => [...tables.users, ...tables.tenants].find((row) => row._id === id) ?? null,
      query,
    },
  };
  tables.users.push({ _id: "platform", role: callerRole });
  return { ctx, collect, query, take };
}

describe("tenant statistics read bounds", () => {
  it("caps per-table reads and marks large counts instead of collecting full history", async () => {
    const { ctx, collect, query, take } = fixture();
    const result = await (stats as unknown as Handler)._handler(ctx, { tenantId: "tenant-a" }) as {
      counts: Record<string, number | "500+" | null>;
    };

    expect(result.counts.clients).toBe("500+");
    expect(result.counts.bills).toBe(2);
    expect(result.counts.users).toBe(1);
    expect(query).toHaveBeenCalledTimes(10);
    expect(take).toHaveBeenCalledTimes(10);
    expect(take).toHaveBeenCalledWith(501, expect.any(Array));
    expect(collect).not.toHaveBeenCalled();
  });

  it("denies tenant admins before reading tenant statistics", async () => {
    const { ctx, query } = fixture("tenant_admin");
    await expect((stats as unknown as Handler)._handler(ctx, { tenantId: "tenant-a" }))
      .rejects.toThrow(/platform admins only/);
    expect(query).not.toHaveBeenCalled();
  });
});
