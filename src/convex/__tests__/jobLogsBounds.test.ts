import { describe, expect, it } from "vitest";
import { clearJob, deleteLog, jobStatus, purgeAll, pruneOld } from "../jobLogs";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type LogRow = {
  _id: string;
  tenantId?: string;
  job: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
  detail?: string;
  uploadId?: string;
  createdAt: number;
};

function fixture(
  logs: LogRow[],
  options: {
    role?: string;
    authenticated?: boolean;
    tenantId?: string | null;
    tenantArchived?: boolean;
  } = {},
) {
  const {
    role = "tenant_admin",
    authenticated = true,
    tenantId = "tenant-a",
    tenantArchived = false,
  } = options;
  const tables = {
    users: [{ _id: "user-a", role, ...(tenantId ? { tenantId } : {}) }],
    tenants: [{ _id: "tenant-a", archived: tenantArchived }],
    jobLogs: logs,
  };
  const readLimits: number[] = [];
  const deleted: string[] = [];
  const ctx = {
    auth: {
      getUserIdentity: async () =>
        authenticated ? { subject: "user-a" } : null,
    },
    db: {
      get: async (id: string) =>
        [...tables.users, ...tables.tenants].find((row) => row._id === id) ?? null,
      delete: async (id: string) => {
        deleted.push(id);
        const index = tables.jobLogs.findIndex((row) => row._id === id);
        if (index >= 0) tables.jobLogs.splice(index, 1);
      },
      query: (table: string) => {
        let rows = table === "jobLogs" ? [...tables.jobLogs] : [];
        const cursor = {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: "tenantId" | "job", value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
              lt: (_f: string, value: number) => {
                rows = rows.filter((row) => row.createdAt < value);
                return q;
              },
              lte: (_f: string, value: number) => {
                rows = rows.filter((row) => row.createdAt <= value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          order: (direction: "asc" | "desc") => {
            rows.sort((a, b) => a.createdAt - b.createdAt);
            if (direction === "desc") rows.reverse();
            return cursor;
          },
          take: async (limit: number) => {
            readLimits.push(limit);
            return rows.slice(0, limit);
          },
          collect: async () => rows,
        };
        return cursor;
      },
    },
  };
  return { ctx, tables, readLimits, deleted };
}

const run = (fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) =>
  (fn as Handler)._handler(ctx, args);

describe("bounded job log operations", () => {
  it("denies unauthenticated users from reading or deleting job telemetry", async () => {
    const log: LogRow = {
      _id: "tenant-log",
      tenantId: "tenant-a",
      job: "aiMeterReading",
      level: "info",
      message: "run",
      createdAt: 1,
    };
    const { ctx, deleted, tables } = fixture([log], { authenticated: false });

    await expect(run(jobStatus, ctx)).rejects.toThrow(/Not authenticated/);
    await expect(run(deleteLog, ctx, { id: log._id })).rejects.toThrow(/Not authenticated/);
    await expect(run(clearJob, ctx, { job: "aiMeterReading" })).rejects.toThrow(/Not authenticated/);
    await expect(run(purgeAll, ctx)).rejects.toThrow(/Not authenticated/);

    expect(deleted).toEqual([]);
    expect(tables.jobLogs).toEqual([log]);
  });

  it("denies tenant admins without an assigned tenant and those in archived tenants", async () => {
    const log: LogRow = {
      _id: "tenant-log",
      tenantId: "tenant-a",
      job: "aiMeterReading",
      level: "info",
      message: "run",
      createdAt: 1,
    };
    const tenantless = fixture([log], { tenantId: null });
    await expect(run(jobStatus, tenantless.ctx)).rejects.toThrow(/No tenant assigned/);
    await expect(run(clearJob, tenantless.ctx, { job: "aiMeterReading" })).rejects.toThrow(/No tenant assigned/);
    expect(tenantless.deleted).toEqual([]);

    const archived = fixture([log], { tenantArchived: true });
    await expect(run(jobStatus, archived.ctx)).rejects.toThrow(/archived/);
    await expect(run(deleteLog, archived.ctx, { id: log._id })).rejects.toThrow(/archived/);
    await expect(run(clearJob, archived.ctx, { job: "aiMeterReading" })).rejects.toThrow(/archived/);
    await expect(run(purgeAll, archived.ctx)).rejects.toThrow(/archived/);
    expect(archived.deleted).toEqual([]);
    expect(archived.tables.jobLogs).toEqual([log]);
  });

  it.each(["office_operator", "field_operator", "collector", "customer", "unassigned"])(
    "denies %s from deleting, clearing, or purging job telemetry",
    async (role) => {
      const log: LogRow = {
        _id: "tenant-log",
        tenantId: "tenant-a",
        job: "aiMeterReading",
        level: "info",
        message: "run",
        createdAt: 1,
      };
      const { ctx, deleted, tables } = fixture([log], { role });

      await expect(run(jobStatus, ctx)).rejects.toThrow(/Forbidden/);
      await expect(run(deleteLog, ctx, { id: log._id })).rejects.toThrow(/Forbidden/);
      await expect(run(clearJob, ctx, { job: "aiMeterReading" })).rejects.toThrow(/Forbidden/);
      await expect(run(purgeAll, ctx)).rejects.toThrow(/Forbidden/);

      expect(deleted).toEqual([]);
      expect(tables.jobLogs).toEqual([log]);
    },
  );

  it("uses tenant scope for tenant admins and global scope only for platform admins", async () => {
    const logs: LogRow[] = [
      { _id: "own", tenantId: "tenant-a", job: "aiMeterReading", level: "info", message: "own", createdAt: 1 },
      { _id: "foreign", tenantId: "tenant-b", job: "aiMeterReading", level: "info", message: "foreign", createdAt: 2 },
      { _id: "global", job: "aiMeterReading", level: "info", message: "global", createdAt: 3 },
    ];
    const tenantAdmin = fixture(logs);

    await run(clearJob, tenantAdmin.ctx, { job: "aiMeterReading" });
    expect(tenantAdmin.tables.jobLogs.map((row) => row._id)).toEqual(["foreign", "global"]);

    const platformAdmin = fixture(logs, { role: "platform_admin" });
    await run(clearJob, platformAdmin.ctx, { job: "aiMeterReading" });
    expect(platformAdmin.tables.jobLogs).toEqual([]);
  });

  it("clears a tenant job in retryable bounded chunks without deleting other tenants or jobs", async () => {
    const ownLogs = Array.from({ length: 4_002 }, (_, index) => ({
      _id: `own-${index}`,
      tenantId: "tenant-a",
      job: "aiMeterReading",
      level: "info" as const,
      message: "run",
      createdAt: index,
    }));
    const foreign: LogRow[] = [
      { _id: "foreign", tenantId: "tenant-b", job: "aiMeterReading", level: "info", message: "run", createdAt: 1 },
      { _id: "other-job", tenantId: "tenant-a", job: "otherJob", level: "info", message: "run", createdAt: 2 },
    ];
    const { ctx, tables, readLimits, deleted } = fixture([...ownLogs, ...foreign]);

    const first = await run(clearJob, ctx, { job: "aiMeterReading" });
    const second = await run(clearJob, ctx, { job: "aiMeterReading" });

    expect(first).toEqual({ removed: 4_000, hasMore: true });
    expect(second).toEqual({ removed: 2, hasMore: false });
    expect(readLimits).toEqual([4_001, 4_001]);
    expect(deleted).toHaveLength(4_002);
    expect(tables.jobLogs.map((row) => row._id)).toEqual(["foreign", "other-job"]);
  });

  it("prunes expired and over-cap rows with bounded reads", async () => {
    const now = Date.now();
    const logs = Array.from({ length: 800 }, (_, index) => ({
      _id: `log-${index}`,
      job: "aiMeterReading",
      level: "success" as const,
      message: "run",
      createdAt: now - (800 - index) * 1_000,
    }));
    const { ctx, tables, readLimits, deleted } = fixture(logs);

    await run(pruneOld, ctx);

    expect(readLimits.every((limit) => limit <= 501)).toBe(true);
    expect(deleted.length).toBeGreaterThan(0);
    expect(tables.jobLogs.length).toBeLessThanOrEqual(500);
  });

  it("loads bounded recent status rows for both global and tenant job telemetry", async () => {
    const logs: LogRow[] = [
      ...Array.from({ length: 700 }, (_, index) => ({
        _id: `global-${index}`,
        job: "aiMeterReading",
        level: "success" as const,
        message: "heartbeat",
        createdAt: index,
      })),
      ...Array.from({ length: 700 }, (_, index) => ({
        _id: `tenant-${index}`,
        tenantId: "tenant-a",
        job: "aiMeterReading",
        level: "success" as const,
        message: "run",
        createdAt: index,
      })),
    ];
    const { ctx, readLimits } = fixture(logs);

    const result = await run(jobStatus, ctx) as { logs: unknown[]; jobs: { total: number }[] };

    expect(readLimits).toEqual([500, 500]);
    expect(result.logs).toHaveLength(200);
    expect(result.jobs[0]?.total).toBeLessThanOrEqual(1_000);
  });

  it("redacts global log payloads and marks them non-deletable for tenant admins", async () => {
    const { ctx } = fixture([
      {
        _id: "global-error",
        job: "aiMeterReading",
        level: "error",
        message: "Upload or cabinet missing",
        detail: "private cross-tenant diagnostic",
        uploadId: "foreign-upload",
        createdAt: 2,
      },
      {
        _id: "tenant-run",
        tenantId: "tenant-a",
        job: "aiMeterReading",
        level: "success",
        message: "Processed this tenant's upload",
        uploadId: "tenant-upload",
        createdAt: 1,
      },
    ]);

    const result = await run(jobStatus, ctx) as {
      logs: Array<{
        _id: string;
        message: string;
        detail?: string;
        uploadId?: string;
        canDelete: boolean;
      }>;
    };

    expect(result.logs).toEqual([
      {
        _id: "global-error",
        job: "aiMeterReading",
        level: "error",
        message: "Background worker heartbeat",
        detail: undefined,
        durationMs: undefined,
        uploadId: undefined,
        canDelete: false,
        createdAt: 2,
      },
      {
        _id: "tenant-run",
        job: "aiMeterReading",
        level: "success",
        message: "Processed this tenant's upload",
        detail: undefined,
        durationMs: undefined,
        uploadId: "tenant-upload",
        canDelete: true,
        createdAt: 1,
      },
    ]);
  });
});
