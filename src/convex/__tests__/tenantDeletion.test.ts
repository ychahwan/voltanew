import { describe, expect, it } from "vitest";
import { TENANT_TABLES, deleteTenantChunkInternal, finalizeTenantDeleteInternal } from "../tenantAdmin";

type Handler = {
  _handler: (
    ctx: unknown,
    args: { tenantId: string; limit: number },
  ) => Promise<{ deleted: number }>;
};

function fixture() {
  const tables: Record<string, Array<Record<string, unknown>>> = {
    tenants: [{ _id: "tenant-a", name: "Tenant A", deletionStartedAt: 1 }],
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
  const deletedStorageIds: string[] = [];
  const indexCalls: string[] = [];

  const ctx = {
    db: {
      system: undefined,
      get: async (tableOrId: string, id?: string) => {
        const target = id ?? tableOrId;
        return Object.values(tables).flat().find((row) => row._id === target) ?? null;
      },
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (index: string, select: (q: unknown) => unknown) => {
            indexCalls.push(`${table}:${index}`);
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            gte: (field: string, value: string) => {
              rows = rows.filter((row) => String(row[field] ?? "") >= value);
              return q;
            },
            lt: (field: string, value: string) => {
              rows = rows.filter((row) => String(row[field] ?? "") < value);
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
          first: async () => rows[0] ?? null,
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
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows[index] = { ...rows[index], ...patch };
        }
      },
    },
    storage: {
      delete: async (id: string) => { deletedStorageIds.push(id); },
    },
  };

  return { ctx, tables, deletedIds, deletedStorageIds, indexCalls };
}

describe("tenant deletion chunk user pagination", () => {
  it("does not let a platform-admin workspace context starve tenant users", async () => {
    const { ctx, tables, deletedIds } = fixture();
    const handler = deleteTenantChunkInternal as unknown as Handler;

    // A small chunk yields one selected row per tenant table. The platform
    // admin is intentionally first in the tenant index result.
    const result = await handler._handler(ctx, { tenantId: "tenant-a", limit: 22 });

    expect(result.deleted).toBe(1);
    expect(deletedIds).toContain("tenant-user");
    expect(tables.users.map((user) => user._id)).toEqual(["platform-admin"]);
  });

  it("uses tenant-indexed notifications and notes plus key-range counters for bounded cleanup", async () => {
    const { ctx, tables, deletedIds, indexCalls } = fixture();
    tables.notifications = [
      { _id: "notification-a", tenantId: "tenant-a", userId: "user-a" },
      { _id: "notification-b", tenantId: "tenant-b", userId: "user-b" },
    ];
    tables.internalNotes = [
      { _id: "note-a", tenantId: "tenant-a", body: "Internal note" },
      { _id: "note-b", tenantId: "tenant-b", body: "Other tenant note" },
    ];
    tables.counters = [
      { _id: "counter-a", key: "tenant-a:bill_number", value: 12 },
      { _id: "counter-b", key: "tenant-b:bill_number", value: 15 },
    ];

    await (deleteTenantChunkInternal as unknown as Handler)._handler(ctx, {
      tenantId: "tenant-a",
      limit: 500,
    });

    expect(deletedIds).toContain("notification-a");
    expect(deletedIds).toContain("note-a");
    expect(deletedIds).toContain("counter-a");
    expect(deletedIds).not.toContain("notification-b");
    expect(deletedIds).not.toContain("note-b");
    expect(deletedIds).not.toContain("counter-b");
    expect(indexCalls).toContain("notifications:by_tenant");
    expect(indexCalls).toContain("internalNotes:by_tenant");
    expect(indexCalls).toContain("counters:by_key");
  });

  it("deletes tenant bill-generation jobs and completion photos without crossing tenant or storage ownership", async () => {
    const { ctx, tables, deletedIds, deletedStorageIds, indexCalls } = fixture();
    tables.billGenerationJobs = [
      { _id: "job-a", tenantId: "tenant-a", status: "queued" },
      { _id: "job-b", tenantId: "tenant-b", status: "queued" },
    ];
    tables.taskCompletionPhotos = [
      { _id: "photo-a", tenantId: "tenant-a", taskId: "task-a", storageId: "storage-orphan" },
      { _id: "photo-shared-a", tenantId: "tenant-a", taskId: "task-b", storageId: "storage-shared" },
      { _id: "photo-shared-b", tenantId: "tenant-b", taskId: "task-c", storageId: "storage-shared" },
    ];

    await (deleteTenantChunkInternal as unknown as Handler)._handler(ctx, {
      tenantId: "tenant-a",
      limit: 500,
    });

    expect(tables.billGenerationJobs.map((row) => row._id)).toEqual(["job-b"]);
    expect(tables.taskCompletionPhotos.map((row) => row._id)).toEqual(["photo-shared-b"]);
    expect(deletedIds).toContain("job-a");
    expect(deletedIds).toContain("photo-a");
    expect(deletedIds).toContain("photo-shared-a");
    expect(indexCalls).toContain("billGenerationJobs:by_tenant_period_created");
    expect(indexCalls).toContain("taskCompletionPhotos:by_tenant");
    expect(indexCalls).toContain("taskCompletionPhotos:by_storage");
    expect(deletedStorageIds).toEqual(["storage-orphan"]);
  });

  it("drains refresh tokens in bounded pages before deleting a session or its user", async () => {
    const { ctx, tables, deletedIds } = fixture();
    tables.authSessions.push({ _id: "session-a", userId: "tenant-user" });
    tables.authRefreshTokens = Array.from({ length: 30 }, (_, index) => ({
      _id: `refresh-${index}`,
      sessionId: "session-a",
    }));
    const handler = deleteTenantChunkInternal as unknown as Handler;

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.authRefreshTokens).toHaveLength(5);
    expect(tables.authSessions).toHaveLength(1);
    expect(tables.users.some((user) => user._id === "tenant-user")).toBe(true);
    expect(deletedIds.filter((id) => id.startsWith("refresh-"))).toHaveLength(25);

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.authRefreshTokens).toHaveLength(0);
    expect(tables.authSessions).toHaveLength(0);
    expect(tables.users.some((user) => user._id === "tenant-user")).toBe(true);

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.users.map((user) => user._id)).toEqual(["platform-admin"]);
  });

  it("drains verification codes before deleting their account or user", async () => {
    const { ctx, tables } = fixture();
    tables.authAccounts.push({ _id: "account-a", userId: "tenant-user" });
    tables.authVerificationCodes = Array.from({ length: 30 }, (_, index) => ({
      _id: `code-${index}`,
      accountId: "account-a",
    }));
    const handler = deleteTenantChunkInternal as unknown as Handler;

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.authVerificationCodes).toHaveLength(5);
    expect(tables.authAccounts).toHaveLength(1);
    expect(tables.users.some((user) => user._id === "tenant-user")).toBe(true);

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.authVerificationCodes).toHaveLength(0);
    expect(tables.authAccounts).toHaveLength(0);
    expect(tables.users.some((user) => user._id === "tenant-user")).toBe(true);

    await handler._handler(ctx, { tenantId: "tenant-a", limit: 500 });
    expect(tables.users.map((user) => user._id)).toEqual(["platform-admin"]);
  });
});

describe("tenant deletion finalization bounds", () => {
  it("clears platform workspace contexts in bounded pages before deleting the tenant", async () => {
    const { ctx, tables } = fixture();
    tables.users.push(...Array.from({ length: 120 }, (_, index) => ({
      _id: `platform-context-${index}`,
      tenantId: "tenant-a",
      role: "platform_admin",
    })));
    const handler = finalizeTenantDeleteInternal as unknown as {
      _handler: (ctx: unknown, args: { tenantId: string }) => Promise<{
        tenantDeleted: boolean;
        complete: boolean;
      }>;
    };

    const first = await handler._handler(ctx, { tenantId: "tenant-a" });
    expect(first).toEqual({ tenantDeleted: false, complete: false });
    expect(tables.tenants).toHaveLength(1);
    expect(tables.users.filter((user) => user.tenantId === "tenant-a" && user.role === "platform_admin"))
      .toHaveLength(21);

    const second = await handler._handler(ctx, { tenantId: "tenant-a" });
    expect(second).toEqual({ tenantDeleted: true, complete: true });
    expect(tables.tenants).toHaveLength(0);
    expect(tables.users.filter((user) => user.tenantId === "tenant-a" && user.role === "platform_admin"))
      .toHaveLength(0);
  });
});
