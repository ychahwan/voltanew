import { describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { deleteStorageIfUnreferenced } from "../storageReferences";

const target = "storage-a" as Id<"_storage">;

function fixture(referencedBy: string[] = []) {
  const refs: Record<string, { field: string; rows: { [key: string]: unknown }[] }> = {
    cabinets: { field: "photoStorageId", rows: [] },
    uploads: { field: "storageId", rows: [] },
    tasks: { field: "imageStorageId", rows: [] },
    taskCompletionPhotos: { field: "storageId", rows: [] },
    expenses: { field: "attachmentId", rows: [] },
  };
  for (const table of referencedBy) {
    refs[table].rows.push({ [refs[table].field]: target });
  }
  const deleted = vi.fn(async () => undefined);
  const ctx = {
    db: {
      query: (table: string) => ({
        withIndex: (index: string, select: (q: unknown) => unknown) => {
          expect(index).toBe("by_storage");
          const definition = refs[table];
          const q = {
            eq: (field: string, value: unknown) => {
              expect(field).toBe(definition.field);
              return value;
            },
          };
          const value = select(q);
          return {
            first: async () => definition.rows.find((row) => row[definition.field] === value) ?? null,
          };
        },
      }),
    },
    storage: { delete: deleted },
  };
  return { ctx, deleted };
}

describe("shared storage cleanup", () => {
  it.each(["cabinets", "uploads", "tasks", "taskCompletionPhotos", "expenses"])(
    "preserves a blob still referenced by %s, including a different tenant",
    async (table) => {
      const { ctx, deleted } = fixture([table]);
      await expect(deleteStorageIfUnreferenced(ctx as never, target)).resolves.toBe(false);
      expect(deleted).not.toHaveBeenCalled();
    },
  );

  it("deletes an unreferenced storage object", async () => {
    const { ctx, deleted } = fixture();
    await expect(deleteStorageIfUnreferenced(ctx as never, target)).resolves.toBe(true);
    expect(deleted).toHaveBeenCalledWith(target);
  });
});
