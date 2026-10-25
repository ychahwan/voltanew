import { describe, expect, it } from "vitest";
import { PURGE_TABLES, purgeChunkInternal } from "../platform";
import schema from "../schema";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: { limit: number }) => Promise<Record<string, number>>;
};

function fixture() {
  const tables: Record<string, Row[]> = Object.fromEntries(
    PURGE_TABLES.map((table) => [table, []]),
  );
  const deletedStorageIds: string[] = [];
  const ctx = {
    db: {
      get: async (id: string) =>
        Object.values(tables).flat().find((row) => row._id === id) ?? null,
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          take: async (limit: number) => rows.slice(0, limit),
          first: async () => rows[0] ?? null,
        };
        return cursor;
      },
      delete: async (id: string) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows.splice(index, 1);
        }
      },
    },
    storage: {
      delete: async (id: string) => { deletedStorageIds.push(id); },
    },
  };
  return { ctx, tables, deletedStorageIds };
}

describe("internal platform data purge", () => {
  it("includes every application schema table in the complete reset list", () => {
    const schemaTables = Object.keys(schema.tables).filter((table) => !table.startsWith("auth"));
    expect(PURGE_TABLES).toEqual(expect.arrayContaining(schemaTables));
  });

  it("purges shared blobs only after their last application reference is removed", async () => {
    const { ctx, tables, deletedStorageIds } = fixture();
    tables.uploads.push({ _id: "upload", storageId: "shared-storage" });
    tables.uploads.push({ _id: "upload-orphan", storageId: "orphan-storage" });
    tables.taskCompletionPhotos.push({ _id: "completion-photo", storageId: "shared-storage" });
    tables.billGenerationJobs.push({ _id: "generation-job" });
    tables.taskTemplates.push({ _id: "task-template" });
    tables.messageTemplates.push({ _id: "message-template" });
    tables.messageLog.push({ _id: "message-log" });
    tables.jobLogs.push({ _id: "job-log" });

    const result = await (purgeChunkInternal as unknown as Handler)._handler(ctx, {
      limit: PURGE_TABLES.length * 2,
    });

    expect(result.billGenerationJobs).toBe(1);
    expect(result.taskCompletionPhotos).toBe(1);
    expect(result.taskTemplates).toBe(1);
    expect(result.messageTemplates).toBe(1);
    expect(result.messageLog).toBe(1);
    expect(result.jobLogs).toBe(1);
    expect(tables.billGenerationJobs).toHaveLength(0);
    expect(tables.taskCompletionPhotos).toHaveLength(0);
    expect(tables.taskTemplates).toHaveLength(0);
    expect(tables.messageTemplates).toHaveLength(0);
    expect(tables.messageLog).toHaveLength(0);
    expect(tables.jobLogs).toHaveLength(0);
    expect(deletedStorageIds).toEqual(["orphan-storage", "shared-storage"]);
  });
});
