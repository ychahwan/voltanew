import { describe, expect, it } from "vitest";
import { clearJob, jobStatus, pruneOld } from "../jobLogs";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type LogRow = {
  _id: string;
  tenantId?: string;
  job: string;
  level: "info" | "success" | "warn" | "error";
  message: string;
  createdAt: number;
};

function fixture(logs: LogRow[], role = "tenant_admin") {
  const tables = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    jobLogs: logs,
  };
  const readLimits: number[] = [];
  const deleted: string[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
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

  it("prunes an oversized job backlog from a bounded oldest-first page", async () => {
    const logs = Array.from({ length: 2_500 }, (_, index) => ({
      _id: `log-${index}`,
      job: "aiMeterReading",
      level: "success" as const,
      message: "run",
      createdAt: index,
    }));
    const { ctx, tables, readLimits, deleted } = fixture(logs);
    const originalCount = tables.jobLogs.length;

    await run(pruneOld, ctx);

    expect(readLimits).toEqual([2_001]);
    expect(deleted.length).toBeGreaterThan(0);
    expect(deleted.length).toBeLessThanOrEqual(2_000);
    expect(tables.jobLogs.length).toBeLessThan(originalCount);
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
});
