import { describe, expect, it, vi } from "vitest";
import { clearJob, deleteLog, purgeAll } from "../jobLogs";
import { listUploads } from "../aiReading";

// Exercise real handlers and auth guards with local database/storage services.
// Convex's transport and argument validation are outside this test's scope.
type Row = Record<string, unknown> & { _id: string };
function fixture(
  role = "tenant_admin",
  tenantId: string | undefined = "tenant-a",
) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId }],
    tenants: [{ _id: "tenant-a", archived: false }],
    jobLogs: [
      { _id: "log-a", tenantId: "tenant-a", job: "aiMeterReading" },
      { _id: "log-b", tenantId: "tenant-b", job: "aiMeterReading" },
      { _id: "global", job: "aiMeterReading" },
      { _id: "other", tenantId: "tenant-a", job: "otherJob" },
    ],
    uploads: [
      {
        _id: "upload-a",
        tenantId: "tenant-a",
        storageId: "photo-a",
        createdAt: 1,
      },
      {
        _id: "upload-b",
        tenantId: "tenant-b",
        storageId: "photo-b",
        createdAt: 2,
      },
    ],
    uploadIntents: [{
      _id: "intent-a",
      tenantId: "tenant-a",
      userId: "user-a",
      kind: "meterPhoto",
      storageId: "photo-a",
      createdAt: 1,
      expiresAt: 60_000,
      consumedAt: 2,
      state: "consumed",
    }],
  };
  const ctx = {
    auth: {
      getUserIdentity: vi.fn(
        async (): Promise<{ subject: string } | null> => ({
          subject: "user-a",
        }),
      ),
    },
    db: {
      get: async (id: string) =>
        Object.values(tables)
          .flat()
          .find((r) => r._id === id) ?? null,
      delete: vi.fn(async (id: string) => {
        for (const rows of Object.values(tables)) {
          const i = rows.findIndex((r) => r._id === id);
          if (i !== -1) rows.splice(i, 1);
        }
      }),
      query: vi.fn((table: string) => {
        let rows = [...tables[table]];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const index = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((r) => r[field] === value);
                return index;
              },
            };
            select(index);
            return cursor;
          },
          order: (direction: "asc" | "desc") => {
            rows.sort((a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0));
            if (direction === "desc") rows.reverse();
            return cursor;
          },
          take: async (count: number) => rows.slice(0, count),
          collect: async () => rows,
        };
        return cursor;
      }),
    },
    storage: {
      getUrl: vi.fn(async (id: string) => `https://storage.invalid/${id}`),
    },
  };
  return { ctx, tables };
}

async function invoke(
  fn: unknown,
  ctx: unknown,
  args: Record<string, unknown> = {},
) {
  const registered = fn as {
    isPublic: boolean;
    _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
  };
  expect(registered.isPublic).toBe(true);
  return registered._handler(ctx, args);
}

const mutations = [
  ["deleteLog", deleteLog, { id: "log-a" }],
  ["clearJob", clearJob, { job: "aiMeterReading" }],
  ["purgeAll", purgeAll, {}],
] as const;

describe("job log deletion authorization", () => {
  it.each(["log-b", "global"])(
    "denies tenant admin deletion of %s",
    async (id) => {
      const { ctx, tables } = fixture();
      await expect(invoke(deleteLog, ctx, { id })).rejects.toThrow(/Forbidden/);
      expect(tables.jobLogs).toHaveLength(4);
      expect(ctx.db.delete).not.toHaveBeenCalled();
    },
  );

  it.each(mutations)(
    "%s deletes only the tenant's selected job logs",
    async (_name, fn, args) => {
      const { ctx, tables } = fixture();
      await invoke(fn, ctx, args);
      expect(tables.jobLogs.map((r) => r._id)).toEqual([
        "log-b",
        "global",
        "other",
      ]);
    },
  );

  it.each(mutations)(
    "%s rejects tenant admins without a tenant",
    async (_name, fn, args) => {
      // Missing scope must never be interpreted as platform/global access.
      const unassigned = fixture();
      delete unassigned.tables.users[0].tenantId;
      await expect(invoke(fn, unassigned.ctx, args)).rejects.toThrow(/tenant/i);
      expect(unassigned.ctx.db.delete).not.toHaveBeenCalled();
    },
  );

  it.each(mutations)(
    "%s preserves authentication, role and archive guards",
    async (_name, fn, args) => {
      for (const role of [
        "customer",
        "collector",
        "field_operator",
        "office_operator",
      ]) {
        const { ctx } = fixture(role);
        await expect(invoke(fn, ctx, args)).rejects.toThrow(/Forbidden/);
        expect(ctx.db.delete).not.toHaveBeenCalled();
      }
      const anonymous = fixture();
      anonymous.ctx.auth.getUserIdentity.mockResolvedValue(null);
      await expect(invoke(fn, anonymous.ctx, args)).rejects.toThrow(
        /Not authenticated/,
      );
      const archived = fixture();
      archived.tables.tenants[0].archived = true;
      await expect(invoke(fn, archived.ctx, args)).rejects.toThrow(/archived/);
    },
  );

  it.each(["log-b", "global"])(
    "allows platform admin deletion of %s",
    async (id) => {
      const { ctx, tables } = fixture("platform_admin");
      await invoke(deleteLog, ctx, { id });
      expect(tables.jobLogs.some((r) => r._id === id)).toBe(false);
    },
  );

  it.each(mutations.slice(1))(
    "%s preserves platform-wide cleanup",
    async (_name, fn, args) => {
      const { ctx, tables } = fixture("platform_admin");
      delete tables.users[0].tenantId;
      await invoke(fn, ctx, args);
      expect(tables.jobLogs.map((r) => r._id)).toEqual(["other"]);
    },
  );
});

describe("upload history authorization", () => {
  it.each(["customer", "collector", "unassigned", "unknown"])(
    "rejects %s before querying uploads or storage",
    async (role) => {
      const { ctx } = fixture(role);
      await expect(invoke(listUploads, ctx)).rejects.toThrow(/Forbidden/);
      expect(ctx.db.query).not.toHaveBeenCalled();
      expect(ctx.storage.getUrl).not.toHaveBeenCalled();
    },
  );

  it.each([
    "field_operator",
    "office_operator",
    "tenant_admin",
    "platform_admin",
  ])("allows tenant-scoped history for %s", async (role) => {
    const { ctx } = fixture(role);
    expect(await invoke(listUploads, ctx)).toEqual([
      expect.objectContaining({
        _id: "upload-a",
        imageUrl: "https://storage.invalid/photo-a",
      }),
    ]);
    expect(ctx.storage.getUrl).toHaveBeenCalledTimes(1);
  });

  it("returns no uploads without an identity, user or tenant", async () => {
    for (const missing of ["identity", "user", "tenant"]) {
      const { ctx, tables } = fixture();
      if (missing === "identity")
        ctx.auth.getUserIdentity.mockResolvedValue(null);
      if (missing === "user") tables.users = [];
      if (missing === "tenant") delete tables.users[0].tenantId;
      expect(await invoke(listUploads, ctx)).toEqual([]);
      expect(ctx.storage.getUrl).not.toHaveBeenCalled();
    }
  });

  it("rejects archived tenants before issuing image URLs", async () => {
    const { ctx, tables } = fixture();
    tables.tenants[0].archived = true;
    await expect(invoke(listUploads, ctx)).rejects.toThrow(/archived/);
    expect(ctx.storage.getUrl).not.toHaveBeenCalled();
  });
});
