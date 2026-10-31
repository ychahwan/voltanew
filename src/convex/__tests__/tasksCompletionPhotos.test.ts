import { describe, expect, it, vi } from "vitest";
import { generateUploadUrl, updateStatus } from "../tasks";

type Handler = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };
const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as Handler)._handler(ctx, args);

function fixture(
  role = "field_operator",
  taskTenant = "tenant-a",
  initialCompletionPhotos: Record<string, unknown>[] = [],
) {
  const now = Date.now();
  const rows = new Map<string, Record<string, unknown>>([
    ["user-a", { _id: "user-a", role, tenantId: "tenant-a", name: "Field tech" }],
    ["tenant-a", { _id: "tenant-a", archived: false }],
    ["task-a", { _id: "task-a", tenantId: taskTenant, assigneeId: "user-a", creatorId: "user-a", title: "Repair", status: "in_progress" }],
    ["intent-a", { _id: "intent-a", tenantId: "tenant-a", userId: "user-a", kind: "taskImage", taskId: "task-a", storageId: "storage-a", ownershipVerifiedAt: now - 500, createdAt: now - 1000, expiresAt: now + 60_000 }],
  ]);
  const inserted: Array<{ table: string; value: Record<string, unknown> }> = [];
  const completionPhotos: Record<string, unknown>[] = initialCompletionPhotos;
  const patch = vi.fn(async (id: string, value: Record<string, unknown>) => {
    rows.set(id, { ...rows.get(id), ...value });
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => rows.get(id) ?? null,
      patch,
      insert: async (table: string, value: Record<string, unknown>) => {
        inserted.push({ table, value });
        if (table === "taskCompletionPhotos") completionPhotos.push({ ...value, _id: `photo-${completionPhotos.length + 1}` });
        return `${table}-${inserted.length}`;
      },
      system: {
        normalizeId: (table: string, id: string) => table === "_storage" && id === "storage-a" ? id : null,
        get: async (_table: string, id: string) => id === "storage-a"
          ? { _creationTime: now, contentType: "image/jpeg", size: 1024 }
          : null,
      },
      query: (table: string) => {
        const cursor = {
          withIndex: (_index: string, callback: (q: unknown) => unknown) => {
            const filters: Array<[string, unknown]> = [];
            const q = {
              eq: (field: string, value: unknown) => { filters.push([field, value]); return q; },
              lt: () => q,
            };
            callback(q);
            const tableRows = table === "taskCompletionPhotos" ? completionPhotos : [];
            cursor.collect = async () => tableRows.filter((photo) => filters.every(([field, value]) => photo[field] === value));
            cursor.take = async () => (await cursor.collect()).slice(0, 6);
            return cursor;
          },
          first: async () => null,
          take: async (): Promise<Record<string, unknown>[]> => [],
          collect: async (): Promise<Record<string, unknown>[]> => [],
        };
        if (![
          "taskCompletionPhotos",
          "uploadIntents",
          "cabinets",
          "uploads",
          "tasks",
          "expenses",
        ].includes(table)) throw new Error(`Unexpected query: ${table}`);
        return cursor;
      },
    },
    storage: { generateUploadUrl: async () => "upload-url" },
  };
  return { ctx, inserted, patch, rows };
}

describe("mobile task completion photos", () => {
  it("lets an assigned field operator request an upload URL for their open task", async () => {
    const { ctx, inserted } = fixture();
    await expect(invoke(generateUploadUrl, ctx, { taskId: "task-a" }))
      .resolves.toEqual({ intentId: "uploadIntents-1" });
    expect(inserted[0]).toMatchObject({ table: "uploadIntents", value: { tenantId: "tenant-a", userId: "user-a", kind: "taskImage" } });
  });

  it("rejects an upload URL for another tenant's task", async () => {
    const { ctx, inserted } = fixture("field_operator", "tenant-b");
    await expect(invoke(generateUploadUrl, ctx, { taskId: "task-a" })).rejects.toThrow(/Task not found/);
    expect(inserted).toHaveLength(0);
  });

  it("completes without a photo when the user skips the prompt", async () => {
    const { ctx, inserted, patch } = fixture();
    await invoke(updateStatus, ctx, { id: "task-a", status: "done" });
    expect(patch).toHaveBeenCalledWith("task-a", expect.objectContaining({ status: "done" }));
    expect(inserted.some((row) => row.table === "taskCompletionPhotos")).toBe(false);
  });

  it("attaches an authorized photo without replacing the task's reference image", async () => {
    const { ctx, inserted, patch, rows } = fixture();
    rows.set("task-a", { ...rows.get("task-a"), imageStorageId: "original-image" });
    await invoke(updateStatus, ctx, {
      id: "task-a", status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    });
    expect(inserted).toContainEqual(expect.objectContaining({
      table: "taskCompletionPhotos",
      value: expect.objectContaining({ taskId: "task-a", storageId: "storage-a", tenantId: "tenant-a", createdBy: "user-a" }),
    }));
    expect(patch).toHaveBeenCalledWith("task-a", expect.objectContaining({ status: "done" }));
    expect(rows.get("task-a")?.imageStorageId).toBe("original-image");
  });

  it("rejects a completion upload intent bound to a different task", async () => {
    const { ctx, inserted, patch, rows } = fixture();
    rows.set("intent-a", { ...rows.get("intent-a"), taskId: "task-b" });

    await expect(invoke(updateStatus, ctx, {
      id: "task-a",
      status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/does not match this task/);

    expect(patch).not.toHaveBeenCalled();
    expect(inserted.filter((row) => row.table === "taskCompletionPhotos")).toHaveLength(0);
    expect(rows.get("intent-a")?.consumedAt).toBeUndefined();

    rows.set("intent-a", { ...rows.get("intent-a"), taskId: undefined });
    await expect(invoke(updateStatus, ctx, {
      id: "task-a",
      status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/does not match this task/);
    expect(patch).not.toHaveBeenCalled();
    expect(inserted.filter((row) => row.table === "taskCompletionPhotos")).toHaveLength(0);
  });

  it("treats a retry after a committed photo completion as idempotent", async () => {
    const { ctx, inserted, patch } = fixture();
    const args = {
      id: "task-a",
      status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    };
    await invoke(updateStatus, ctx, args);
    await invoke(updateStatus, ctx, args);
    expect(inserted.filter((row) => row.table === "taskCompletionPhotos")).toHaveLength(1);
    expect(patch).toHaveBeenCalledTimes(2); // first status update + upload-intent consumption
  });

  it("fails closed on an oversized legacy photo set without reading unbounded history", async () => {
    const photos = Array.from({ length: 6 }, (_, index) => ({
      _id: `photo-${index}`,
      taskId: "task-a",
      tenantId: "tenant-a",
      storageId: `storage-${index}`,
      createdBy: "user-a",
    }));
    const { ctx, patch, inserted, rows } = fixture("field_operator", "tenant-a", photos);
    rows.set("task-a", { ...rows.get("task-a"), status: "done" });
    await expect(invoke(updateStatus, ctx, {
      id: "task-a",
      status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/more than 5 completion photos/);
    expect(patch).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });

  it("rejects a foreign-tenant completion-photo association on retry", async () => {
    const { ctx, patch, inserted, rows } = fixture("field_operator", "tenant-a", [{
      _id: "photo-foreign",
      taskId: "task-a",
      tenantId: "tenant-b",
      storageId: "storage-a",
      createdBy: "user-a",
    }]);
    rows.set("task-a", { ...rows.get("task-a"), status: "done" });
    await expect(invoke(updateStatus, ctx, {
      id: "task-a",
      status: "done",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/another tenant/);
    expect(patch).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });

  it("rejects unapproved storage references and photos on non-done status", async () => {
    const { ctx, inserted, patch } = fixture();
    await expect(invoke(updateStatus, ctx, {
      id: "task-a", status: "done",
      completionImages: [{ storageId: "not-storage", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/Invalid or duplicate completion photo/);
    await expect(invoke(updateStatus, ctx, {
      id: "task-a", status: "in_progress",
      completionImages: [{ storageId: "storage-a", uploadIntentId: "intent-a" }],
    })).rejects.toThrow(/Completion photos require done status/);
    expect(patch).not.toHaveBeenCalled();
    expect(inserted).toHaveLength(0);
  });
});
