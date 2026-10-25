import { describe, expect, it } from "vitest";
import { removeAll } from "../tasks";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type TaskRow = { _id: string; tenantId: string; title: string; status: string };

function fixture(
  taskCount: number,
  role = "tenant_admin",
  completionPhotos: Record<string, unknown>[] = [],
) {
  const tasks: TaskRow[] = Array.from({ length: taskCount + 3 }, (_, index) => ({
    _id: `task-${index}`,
    tenantId: index < taskCount ? "tenant-a" : "tenant-b",
    title: `Task ${index}`,
    status: "todo",
  }));
  const docs = new Map<string, Record<string, unknown>>([
    ["user-a", { _id: "user-a", tenantId: "tenant-a", role }],
    ["tenant-a", { _id: "tenant-a", archived: false }],
  ]);
  const deleted: string[] = [];
  const readLimits: number[] = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => docs.get(id) ?? null,
      delete: async (id: string) => {
        deleted.push(id);
      },
      query: (table: string) => {
        let selected: Record<string, unknown>[] = table === "tasks"
          ? tasks.filter((task) => !deleted.includes(task._id))
          : table === "taskCompletionPhotos" ? [...completionPhotos] : [];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: string) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          take: async (limit: number) => {
            if (table === "tasks") readLimits.push(limit);
            return selected.slice(0, limit);
          },
          collect: async () => selected,
        };
        return cursor;
      },
    },
  };
  return { ctx, deleted, readLimits };
}

const invoke = (ctx: unknown) =>
  (removeAll as unknown as Handler)._handler(ctx, {});

describe("bounded tenant task deletion", () => {
  it("removes tenant tasks in bounded repeatable batches without touching another tenant", async () => {
    const { ctx, deleted, readLimits } = fixture(203);

    const first = await invoke(ctx) as { removed: number; hasMore: boolean };
    const second = await invoke(ctx) as { removed: number; hasMore: boolean };
    const third = await invoke(ctx) as { removed: number; hasMore: boolean };

    expect(first).toEqual({ removed: 100, hasMore: true });
    expect(second).toEqual({ removed: 100, hasMore: true });
    expect(third).toEqual({ removed: 3, hasMore: false });
    expect(deleted).toHaveLength(203);
    expect(deleted.some((id) => id === "task-203" || id === "task-204" || id === "task-205")).toBe(false);
    expect(readLimits).toEqual([101, 101, 101]);
  });

  it("denies a non-admin before reading or deleting tenant tasks", async () => {
    const { ctx, deleted, readLimits } = fixture(2, "office_operator");

    await expect(invoke(ctx)).rejects.toThrow(/Forbidden/);
    expect(readLimits).toEqual([]);
    expect(deleted).toEqual([]);
  });

  it("preserves tasks and photos when a completion-photo link crosses tenants", async () => {
    const foreignPhoto = {
      _id: "photo-foreign",
      taskId: "task-0",
      tenantId: "tenant-b",
      storageId: "storage-foreign",
      createdBy: "user-b",
    };
    const { ctx, deleted } = fixture(1, "tenant_admin", [foreignPhoto]);

    await expect(invoke(ctx)).rejects.toThrow(/another tenant/);
    expect(deleted).toEqual([]);
  });
});
