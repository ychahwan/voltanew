import { describe, expect, it, vi } from "vitest";
import {
  create,
  createTemplate,
  imageUrl,
  list as listTasks,
  staffDirectory,
  templateDirectory,
  updateDetails,
  updateStatus,
  updateTemplate,
} from "../tasks";
import { LIMITS } from "../../lib/limits";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role = "office_operator") {
  const rows: Record<string, Record<string, unknown>> = {
    "user-a": { _id: "user-a", role, tenantId: "tenant-a", name: "Operator" },
    "tenant-a": { _id: "tenant-a", archived: false },
    "customer-a": { _id: "customer-a", role: "customer", tenantId: "tenant-a" },
    "field-a": { _id: "field-a", role: "field_operator", tenantId: "tenant-a" },
    "admin-a": {
      _id: "admin-a",
      role: "tenant_admin",
      tenantId: "tenant-a",
      name: "Tenant Admin",
    },
    "field-other": {
      _id: "field-other",
      role: "field_operator",
      tenantId: "tenant-b",
    },
    "template-a": {
      _id: "template-a",
      tenantId: "tenant-a",
      title: "Inspect cabinet",
      priority: "medium",
      defaultAssigneeId: "customer-a",
    },
    "task-a": {
      _id: "task-a",
      tenantId: "tenant-a",
      creatorId: "user-a",
      assigneeId: "field-a",
      title: "Inspect cabinet",
      status: "todo",
      priority: "medium",
      createdAt: 1,
    },
  };
  const get = vi.fn(async (id: string) => rows[id] ?? null);
  const insert = vi.fn(
    async (table: string, value: Record<string, unknown>) => {
      const id = `${table}-new`;
      rows[id] = { ...value, _id: id };
      return id;
    },
  );
  const patch = vi.fn(async () => undefined);
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      normalizeId: (table: string, id: string) =>
        table === "users" && rows[id]?.role ? id : null,
      insert,
      patch,
      system: {
        normalizeId: (table: string, id: string) =>
          table === "_storage" && id === "storage-a" ? id : null,
      },
    },
  };
  return { ctx, get, insert, patch };
}

async function invoke(
  fn: unknown,
  ctx: unknown,
  args: Record<string, unknown>,
) {
  return (fn as unknown as Handler)._handler(ctx, args);
}

describe("task assignment authorization", () => {
  it("rejects descriptions beyond the UI limit before creating a task", async () => {
    const { ctx, insert } = fixture();
    await expect(
      invoke(create, ctx, {
        title: "Inspect cabinet",
        description: "x".repeat(LIMITS.description + 1),
        priority: "medium",
      }),
    ).rejects.toThrow(/Description must be 500 characters or fewer/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("accepts the description limit and trims the stored task description", async () => {
    const { ctx, insert } = fixture();
    const description = ` ${"x".repeat(LIMITS.description - 2)} `;
    await invoke(create, ctx, {
      title: "Inspect cabinet",
      description,
      priority: "medium",
    });
    expect(insert).toHaveBeenCalledWith(
      "tasks",
      expect.objectContaining({
        description: "x".repeat(LIMITS.description - 2),
      }),
    );
  });

  it("rejects an oversized task description edit without patching", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        description: "x".repeat(LIMITS.description + 1),
      }),
    ).rejects.toThrow(/Description must be 500 characters or fewer/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("enforces the same description limit for template create and update", async () => {
    const { ctx, insert, patch } = fixture("tenant_admin");
    const oversized = "x".repeat(LIMITS.description + 1);
    await expect(
      invoke(createTemplate, ctx, {
        name: "Cabinet check",
        title: "Inspect cabinet",
        description: oversized,
        priority: "medium",
        triggerStatus: "offline",
      }),
    ).rejects.toThrow(/Description must be 500 characters or fewer/);
    await expect(
      invoke(updateTemplate, ctx, { id: "template-a", description: oversized }),
    ).rejects.toThrow(/Description must be 500 characters or fewer/);
    expect(insert).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it.each(["2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10"])(
    "rejects impossible due date %s when creating a task",
    async (dueDate) => {
      const { ctx, insert } = fixture();
      await expect(
        invoke(create, ctx, {
          title: "Inspect cabinet",
          priority: "medium",
          dueDate,
        }),
      ).rejects.toThrow(/valid YYYY-MM-DD/);
      expect(insert).not.toHaveBeenCalled();
    },
  );

  it("accepts a real leap day when creating a task", async () => {
    const { ctx, insert } = fixture();
    await invoke(create, ctx, {
      title: "Inspect cabinet",
      priority: "medium",
      dueDate: "2024-02-29",
    });
    expect(insert).toHaveBeenCalledWith(
      "tasks",
      expect.objectContaining({ dueDate: "2024-02-29" }),
    );
  });

  it("rejects an impossible due date when editing a task without writing", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        dueDate: "2026-02-31",
      }),
    ).rejects.toThrow(/valid YYYY-MM-DD/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("accepts a real leap day when editing a task", async () => {
    const { ctx, patch } = fixture();
    await invoke(updateDetails, ctx, { id: "task-a", dueDate: "2024-02-29" });
    expect(patch).toHaveBeenCalledWith(
      "task-a",
      expect.objectContaining({ dueDate: "2024-02-29" }),
    );
  });

  it("rejects assigning a task to a same-tenant customer", async () => {
    const { ctx, insert } = fixture();
    await expect(
      invoke(create, ctx, {
        title: "Private operational task",
        priority: "high",
        assigneeId: "customer-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects assigning a task to the tenant admin — only field/office operators and collectors receive work", async () => {
    const { ctx, insert } = fixture();
    await expect(
      invoke(create, ctx, {
        title: "Private operational task",
        priority: "high",
        assigneeId: "admin-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects the tenant admin as a template default assignee", async () => {
    const { ctx, insert } = fixture("tenant_admin");
    await expect(
      invoke(createTemplate, ctx, {
        name: "Cabinet check",
        title: "Inspect cabinet",
        priority: "medium",
        triggerStatus: "offline",
        defaultAssigneeId: "admin-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects changing an existing task assignee to the tenant admin", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        assigneeId: "admin-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("rejects a customer as a template default assignee", async () => {
    const { ctx, insert } = fixture("tenant_admin");
    await expect(
      invoke(createTemplate, ctx, {
        name: "Cabinet check",
        title: "Inspect cabinet",
        priority: "medium",
        triggerStatus: "offline",
        defaultAssigneeId: "customer-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects changing an existing task assignee to a customer", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        assigneeId: "customer-a",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("clears an existing assignment when explicitly requested", async () => {
    const { ctx, patch } = fixture();
    await invoke(updateDetails, ctx, {
      id: "task-a",
      clearAssignee: true,
    });
    expect(patch).toHaveBeenCalledWith(
      "task-a",
      expect.objectContaining({ assigneeId: undefined }),
    );
  });

  it("rejects conflicting clear and reassignment requests", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        clearAssignee: true,
        assigneeId: "field-a",
      }),
    ).rejects.toThrow(/either to clear/);
    expect(patch).not.toHaveBeenCalled();
  });

  it("allows assignment to a supported same-tenant staff role", async () => {
    const { ctx, insert } = fixture();
    await invoke(create, ctx, {
      title: "Inspect cabinet",
      priority: "medium",
      assigneeId: "field-a",
    });
    expect(insert).toHaveBeenCalledWith(
      "tasks",
      expect.objectContaining({ assigneeId: "field-a" }),
    );
  });

  it("rejects an otherwise assignable staff member from another tenant", async () => {
    const { ctx, insert } = fixture();
    await expect(
      invoke(create, ctx, {
        title: "Inspect cabinet",
        priority: "medium",
        assigneeId: "field-other",
      }),
    ).rejects.toThrow(/Assignee not found/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects malformed task image IDs before creating the task", async () => {
    const { ctx, insert } = fixture();
    await expect(
      invoke(create, ctx, {
        title: "Inspect cabinet",
        priority: "medium",
        imageStorageId: "not-a-storage-id",
        imageUploadIntentId: "intent-a",
      }),
    ).rejects.toThrow(/Invalid task image reference/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects malformed replacement image IDs before updating the task", async () => {
    const { ctx, patch } = fixture();
    await expect(
      invoke(updateDetails, ctx, {
        id: "task-a",
        imageStorageId: "not-a-storage-id",
        imageUploadIntentId: "intent-a",
      }),
    ).rejects.toThrow(/Invalid task image reference/);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("task access authorization", () => {
  it("loads only assignable roles through the tenant-role index, not the full customer directory", async () => {
    const roles = ["office_operator", "field_operator", "collector"];
    const indexedReads: Array<{
      index: string;
      tenantId?: unknown;
      role?: unknown;
      limit?: number;
    }> = [];
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "admin-a" }) },
      db: {
        get: async (id: string) =>
          id === "admin-a"
            ? { _id: "admin-a", role: "tenant_admin", tenantId: "tenant-a" }
            : id === "tenant-a"
              ? { _id: "tenant-a", archived: false }
              : null,
        query: (table: string) => {
          let selectedRole: unknown;
          let selectedTenant: unknown;
          const cursor = {
            withIndex: (index: string, select: (q: unknown) => unknown) => {
              const q = {
                eq: (field: string, value: unknown) => {
                  if (field === "tenantId") selectedTenant = value;
                  if (field === "role") selectedRole = value;
                  return q;
                },
              };
              select(q);
              indexedReads.push({
                index,
                tenantId: selectedTenant,
                role: selectedRole,
              });
              return cursor;
            },
            take: async (limit: number) => {
              const read = indexedReads[indexedReads.length - 1];
              if (read) read.limit = limit;
              if (table !== "users" || !roles.includes(String(selectedRole)))
                return [];
              // Simulate a very large customer population that must not be read
              // by this picker; only the indexed role range is materialized.
              return [
                {
                  _id: `${String(selectedRole)}-1`,
                  tenantId: selectedTenant,
                  role: selectedRole,
                  name: "Staff",
                },
              ];
            },
          };
          return cursor;
        },
      },
    };

    const result = (await invoke(staffDirectory, ctx, {})) as Array<{
      role: string;
    }>;
    expect(result.map(({ role }) => role).sort()).toEqual(roles.sort());
    expect(indexedReads).toHaveLength(3);
    expect(
      indexedReads.every(
        (read) =>
          read.index === "by_tenant_role" &&
          read.tenantId === "tenant-a" &&
          read.limit === 501,
      ),
    ).toBe(true);
  });

  it("fails closed rather than returning an incomplete staff roster above the indexed bound", async () => {
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "admin-a" }) },
      db: {
        get: async (id: string) =>
          id === "admin-a"
            ? { _id: "admin-a", role: "tenant_admin", tenantId: "tenant-a" }
            : id === "tenant-a"
              ? { _id: "tenant-a", archived: false }
              : null,
        query: () => ({
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = { eq: () => q };
            select(q);
            return {
              take: async (limit: number) =>
                Array.from({ length: limit }, (_, i) => ({
                  _id: `staff-${i}`,
                  tenantId: "tenant-a",
                  role: "office_operator",
                })),
            };
          },
        }),
      },
    };

    await expect(invoke(staffDirectory, ctx, {})).rejects.toThrow(
      /paginated staff search is required/i,
    );
  });

  it("returns no task or directory rows to customers before data reads", async () => {
    const { ctx } = fixture("customer");
    const query = vi.fn();
    const guardedCtx = { ...ctx, db: { ...ctx.db, query } };
    await expect(invoke(listTasks, guardedCtx, {})).resolves.toEqual([]);
    await expect(invoke(staffDirectory, guardedCtx, {})).resolves.toEqual([]);
    await expect(invoke(templateDirectory, guardedCtx, {})).resolves.toEqual(
      [],
    );
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects an unrecognized role before task or directory data reads", async () => {
    const { ctx } = fixture("unknown_role");
    const query = vi.fn();
    const guardedCtx = { ...ctx, db: { ...ctx.db, query } };
    for (const handler of [listTasks, staffDirectory, templateDirectory]) {
      await expect(invoke(handler, guardedCtx, {})).rejects.toThrow(
        /no recognized role/,
      );
    }
    expect(query).not.toHaveBeenCalled();
  });

  it("prevents customers from reading or changing tasks even if legacy data assigned one", async () => {
    const { ctx, get, patch } = fixture("customer");
    await expect(invoke(imageUrl, ctx, { id: "task-a" })).rejects.toThrow(
      /staff only/,
    );
    await expect(
      invoke(updateStatus, ctx, { id: "task-a", status: "done" }),
    ).rejects.toThrow(/staff only/);
    expect(get).not.toHaveBeenCalledWith("task-a");
    expect(patch).not.toHaveBeenCalled();
  });

  it("filters assigned/created task index results to the caller tenant", async () => {
    const user = {
      _id: "user-a",
      role: "field_operator",
      tenantId: "tenant-a",
      name: "Operator",
    };
    const taskRows: Record<string, unknown>[] = [
      {
        _id: "task-a",
        tenantId: "tenant-a",
        creatorId: "user-a",
        title: "Own task",
        status: "todo",
        priority: "low",
        createdAt: 1,
      },
      {
        _id: "task-foreign",
        tenantId: "tenant-b",
        assigneeId: "user-a",
        creatorId: "other-user",
        title: "Foreign task",
        status: "todo",
        priority: "high",
        createdAt: 2,
      },
    ];
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: {
        get: async (id: string) =>
          id === "user-a"
            ? user
            : id === "tenant-a"
              ? { _id: "tenant-a", archived: false }
              : null,
        query: (table: string) => {
          let rows = table === "tasks" ? taskRows : [];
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
            collect: async () => rows,
            order: () => cursor,
            take: async (limit: number) => rows.slice(0, limit),
          };
          return cursor;
        },
      },
      storage: { getUrl: async () => null },
    };
    const result = (await invoke(listTasks, ctx, {})) as Array<{
      _id: string;
      title: string;
    }>;
    expect(result.map((task) => task._id)).toEqual(["task-a"]);
    expect(result.some((task) => task.title === "Foreign task")).toBe(false);
  });

  it("redacts cross-tenant creator and assignee names from a tenant-owned legacy task", async () => {
    const admin = {
      _id: "user-a",
      role: "tenant_admin",
      tenantId: "tenant-a",
      name: "Tenant Admin",
    };
    const foreignTask = {
      _id: "task-a",
      tenantId: "tenant-a",
      creatorId: "creator-b",
      assigneeId: "assignee-b",
      title: "Inspect cabinet",
      status: "todo",
      priority: "medium",
      createdAt: 1,
    };
    const users: Record<string, Record<string, unknown>> = {
      "user-a": admin,
      "tenant-a": { _id: "tenant-a", archived: false },
      "creator-b": {
        _id: "creator-b",
        tenantId: "tenant-b",
        name: "Private Foreign Creator",
      },
      "assignee-b": {
        _id: "assignee-b",
        tenantId: "tenant-b",
        name: "Private Foreign Assignee",
      },
    };
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: {
        get: async (id: string) => users[id] ?? null,
        query: (table: string) => {
          let rows: Record<string, unknown>[] =
            table === "tasks" ? [foreignTask] : [];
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
            collect: async () => rows,
            order: () => cursor,
            take: async (limit: number) => rows.slice(0, limit),
          };
          return cursor;
        },
      },
      storage: { getUrl: async () => null },
    };

    const [task] = (await invoke(listTasks, ctx, {})) as Array<{
      assigneeName: string | null;
      creatorName: string;
    }>;
    expect(task?.assigneeName).toBeNull();
    expect(task?.creatorName).toBe("—");
    expect(JSON.stringify(task)).not.toContain("Private Foreign");
  });
});
