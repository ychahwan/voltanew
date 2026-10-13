import { describe, expect, it } from "vitest";
import { TENANT_TABLES, deleteTenantChunkInternal } from "../tenantAdmin";

type Handler = {
  _handler: (
    ctx: unknown,
    args: { tenantId: string; limit: number },
  ) => Promise<{ deleted: number }>;
};

function fixture() {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    users: [
      { _id: "platform-admin", tenantId: "tenant-a", role: "platform_admin" },
      { _id: "tenant-user", tenantId: "tenant-a", role: "office_operator" },
    ],
    counters: [],
    authSessions: [],
    authRefreshTokens: [],
    authAccounts: [],
    authVerificationCodes: [],
  };
  for (const { table } of TENANT_TABLES) tables[table] ??= [];
  const deletedIds: string[] = [];

  const ctx = {
    db: {
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          filter: (predicate: (q: unknown) => unknown) => {
            const q = {
              field: (name: string) => ({ field: name }),
              eq: (left: { field: string }, value: unknown) => ({ op: "eq", left, value }),
              neq: (left: { field: string }, value: unknown) => ({ op: "neq", left, value }),
            };
            const condition = predicate(q) as {
              op: "eq" | "neq";
              left: { field: string };
              value: unknown;
            };
            rows = rows.filter(
              (row) =>
                condition.op === "eq"
                  ? row[condition.left.field] === condition.value
                  : row[condition.left.field] !== condition.value,
            );
            return cursor;
          },
          take: async (count: number) => rows.slice(0, count),
          collect: async () => rows,
        };
        return cursor;
      },
      delete: async (id: string) => {
        deletedIds.push(id);
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows.splice(index, 1);
        }
      },
    },
  };

  return { ctx, tables, deletedIds };
}

describe("tenant deletion chunk user pagination", () => {
  it("does not let a platform-admin workspace context starve tenant users", async () => {
    const { ctx, tables, deletedIds } = fixture();
    const handler = deleteTenantChunkInternal as unknown as Handler;

    // 22 rows split across 22 tables gives one user per chunk. The platform
    // admin is intentionally first in the tenant index result.
    const result = await handler._handler(ctx, { tenantId: "tenant-a", limit: 22 });

    expect(result.deleted).toBe(1);
    expect(deletedIds).toContain("tenant-user");
    expect(tables.users.map((user) => user._id)).toEqual(["platform-admin"]);
  });
});
