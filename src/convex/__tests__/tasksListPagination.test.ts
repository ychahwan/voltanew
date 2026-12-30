import { describe, expect, it } from "vitest";
import { dashboardSummary, directoryCount, list, listPage } from "../tasks";

type PaginationArgs = {
  kind: "tenant" | "assigned" | "created";
  status?: "todo" | "in_progress" | "done";
  priority?: "low" | "medium" | "high" | "urgent";
  dueDate?: string;
  assigneeId?: string;
  unassigned?: boolean;
  paginationOpts: { numItems: number; cursor: string | null };
};
type Handler = { _handler: (ctx: unknown, args: PaginationArgs) => Promise<{
  page: Array<{ _id: string; title: string; createdAt: number }>;
  isDone: boolean;
  continueCursor: string;
}> };

function fixture(
  role: string,
  taskRows: Record<string, unknown>[],
  tenantId: string | undefined = "tenant-a",
) {
  const user = { _id: "user-a", role, tenantId, name: "Operator" };
  const rows = new Map<string, Record<string, unknown>>([
    ["user-a", user],
    ["tenant-a", { _id: "tenant-a", archived: false }],
    ...taskRows.map((task) => [String(task._id), task] as const),
  ]);
  const calls: Array<{ table: string; index?: string; order?: string; filters: Array<[string, unknown]>; numItems?: number }> = [];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => rows.get(id) ?? null,
      query: (table: string) => {
        let selected = table === "tasks" ? [...taskRows] : [];
        const call = { table, filters: [] as Array<[string, unknown]> } as typeof calls[number];
        calls.push(call);
        const cursor = {
          withIndex: (index: string, select: (q: unknown) => unknown) => {
            call.index = index;
            const q = { eq: (field: string, value: unknown) => {
              call.filters.push([field, value]);
              selected = selected.filter((row) => row[field] === value);
              return q;
            } };
            select(q);
            return cursor;
          },
          order: (order: string) => {
            call.order = order;
            selected.sort((a, b) => order === "desc"
              ? Number(b.createdAt) - Number(a.createdAt)
              : Number(a.createdAt) - Number(b.createdAt));
            return cursor;
          },
          filter: (predicate: unknown) => {
            const filterBuilder = {
              field: (field: string) => ({ field }),
              eq: (left: { field: string }, right: unknown) =>
                (row: Record<string, unknown>) => row[left.field] === right,
              and: (...conditions: Array<(row: Record<string, unknown>) => boolean>) =>
                (row: Record<string, unknown>) => conditions.every((condition) => condition(row)),
            };
            const expression = (predicate as (q: typeof filterBuilder) => (row: Record<string, unknown>) => boolean)(filterBuilder);
            selected = selected.filter(expression);
            return cursor;
          },
          paginate: async ({ numItems, cursor: pageCursor }: { numItems: number; cursor: string | null }) => {
            call.numItems = numItems;
            const start = pageCursor ? Number(pageCursor) : 0;
            const end = Math.min(start + numItems, selected.length);
            return {
              page: selected.slice(start, end),
              isDone: end >= selected.length,
              continueCursor: String(end),
            };
          },
          take: async (limit: number) => {
            call.numItems = limit;
            return selected.slice(0, limit);
          },
        };
        return cursor;
      },
    },
    storage: { getUrl: async () => null },
  };
  return { ctx, calls };
}

const invoke = (ctx: unknown, args: PaginationArgs) =>
  (listPage as unknown as Handler)._handler(ctx, args);
const invokeDashboardSummary = (ctx: unknown) =>
  (dashboardSummary as unknown as { _handler: (ctx: unknown, args: Record<string, never>) => Promise<{
    available: boolean;
    openCount: number;
    overdueCount: number;
    byAssignee: Array<{ name: string; open: number; todo: number; inProg: number }>;
  }> })
    ._handler(ctx, {});
const invokeLegacyList = (ctx: unknown) =>
  (list as unknown as { _handler: (ctx: unknown, args: Record<string, never>) => Promise<unknown> })
    ._handler(ctx, {});
const invokeDirectoryCount = (ctx: unknown, status?: PaginationArgs["status"]) =>
  (directoryCount as unknown as { _handler: (ctx: unknown, args: { status?: PaginationArgs["status"] }) => Promise<{ totalRecordCount: number } | null> })
    ._handler(ctx, status ? { status } : {});

describe("bounded task feed", () => {
  it("counts tenant tasks for admins and de-duplicates a staff member's assigned/created tasks", async () => {
    const adminRows = [
      { _id: "one", tenantId: "tenant-a", creatorId: "user-a" },
      { _id: "two", tenantId: "tenant-a", creatorId: "user-b" },
      { _id: "foreign", tenantId: "tenant-b", creatorId: "user-a" },
    ];
    const admin = fixture("tenant_admin", adminRows);
    await expect(invokeDirectoryCount(admin.ctx)).resolves.toEqual({ totalRecordCount: 2 });

    const staffRows = [
      { _id: "both", tenantId: "tenant-a", creatorId: "user-a", assigneeId: "user-a" },
      { _id: "assigned", tenantId: "tenant-a", creatorId: "user-b", assigneeId: "user-a" },
      { _id: "created", tenantId: "tenant-a", creatorId: "user-a", assigneeId: "user-b" },
      { _id: "foreign", tenantId: "tenant-b", creatorId: "user-a", assigneeId: "user-a" },
    ];
    const staff = fixture("field_operator", staffRows);
    await expect(invokeDirectoryCount(staff.ctx)).resolves.toEqual({ totalRecordCount: 3 });
    expect(staff.calls.map((call) => call.index)).toEqual([
      "by_tenant_assignee_createdAt",
      "by_tenant_creator_createdAt",
    ]);
  });

  it("pages newest tenant tasks first and clamps admin page size", async () => {
    const taskRows = Array.from({ length: 121 }, (_, index) => ({
      _id: `task-${index}`, tenantId: "tenant-a", creatorId: "user-a",
      title: `Task ${index}`, status: "todo", priority: "low", createdAt: index,
    }));
    const { ctx, calls } = fixture("tenant_admin", taskRows);

    const first = await invoke(ctx, { kind: "tenant", paginationOpts: { numItems: 200, cursor: null } });
    expect(first.page).toHaveLength(100);
    expect(first.page[0]?.createdAt).toBe(120);
    expect(first.page[first.page.length - 1]?.createdAt).toBe(21);
    expect(first.isDone).toBe(false);
    expect(calls[0]).toMatchObject({
      index: "by_tenant_createdAt",
      order: "desc",
      filters: [["tenantId", "tenant-a"]],
      numItems: 100,
    });

    const second = await invoke(ctx, {
      kind: "tenant",
      paginationOpts: { numItems: 100, cursor: first.continueCursor },
    });
    expect(second.page.map((task) => task._id)).toEqual(
      Array.from({ length: 21 }, (_, index) => `task-${20 - index}`),
    );
    expect(second.isDone).toBe(true);
  });

  it("filters status before pagination and counts the complete filtered feed", async () => {
    const taskRows = Array.from({ length: 62 }, (_, index) => ({
      _id: `task-${index}`,
      tenantId: "tenant-a",
      creatorId: "user-a",
      title: `Task ${index}`,
      status: index < 60 ? "done" : "todo",
      priority: "low",
      createdAt: index,
    }));
    const { ctx, calls } = fixture("tenant_admin", taskRows);

    const first = await invoke(ctx, {
      kind: "tenant",
      status: "todo",
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(first.page.map((task) => task._id)).toEqual(["task-61"]);
    expect(calls[0]).toMatchObject({
      index: "by_tenant_status_createdAt",
      filters: [["tenantId", "tenant-a"], ["status", "todo"]],
    });
    await expect(invokeDirectoryCount(ctx, "todo")).resolves.toEqual({
      totalRecordCount: 2,
    });
  });

  it.each([
    ["assigned", "by_tenant_assignee_status_createdAt", "assigneeId"],
    ["created", "by_tenant_creator_status_createdAt", "creatorId"],
  ] as const)("filters a staff member's %s feed before pagination", async (kind, index, identityField) => {
    const rows = [
      { _id: "older-match", tenantId: "tenant-a", [identityField]: "user-a", status: "todo", title: "Match", createdAt: 1 },
      { _id: "newer-other-status", tenantId: "tenant-a", [identityField]: "user-a", status: "done", title: "Other", createdAt: 2 },
      { _id: "foreign-match", tenantId: "tenant-b", [identityField]: "user-a", status: "todo", title: "Foreign", createdAt: 3 },
    ];
    const { ctx, calls } = fixture("field_operator", rows);
    const result = await invoke(ctx, {
      kind,
      status: "todo",
      paginationOpts: { numItems: 1, cursor: null },
    });
    expect(result.page.map((task) => task._id)).toEqual(["older-match"]);
    expect(calls[0]).toMatchObject({
      index,
      filters: [["tenantId", "tenant-a"], [identityField, "user-a"], ["status", "todo"]],
    });
  });

  it.each([
    ["assigned", "by_tenant_assignee_createdAt", "assigneeId"],
    ["created", "by_tenant_creator_createdAt", "creatorId"],
  ] as const)("scopes %s pages by both caller tenant and identity", async (kind, index, identityField) => {
    const taskRows = [
      { _id: "own", tenantId: "tenant-a", [identityField]: "user-a", title: "Own", createdAt: 1 },
      { _id: "foreign", tenantId: "tenant-b", [identityField]: "user-a", title: "Foreign", createdAt: 2 },
      { _id: "other-user", tenantId: "tenant-a", [identityField]: "user-b", title: "Other", createdAt: 3 },
    ];
    const { ctx, calls } = fixture("field_operator", taskRows);
    const result = await invoke(ctx, { kind, paginationOpts: { numItems: 25, cursor: null } });
    expect(result.page.map((task) => task._id)).toEqual(["own"]);
    expect(calls[0]).toMatchObject({
      index,
      order: "desc",
      filters: [["tenantId", "tenant-a"], [identityField, "user-a"]],
    });
  });

  it("rejects a caller-selected all-tenant feed for a non-admin before reading tasks", async () => {
    const { ctx, calls } = fixture("field_operator", []);
    await expect(invoke(ctx, { kind: "tenant", paginationOpts: { numItems: 25, cursor: null } }))
      .rejects.toThrow(/does not match this account role/);
    expect(calls).toHaveLength(0);
  });

  it("returns an empty terminal feed to customer accounts", async () => {
    const { ctx, calls } = fixture("customer", [
      { _id: "task-a", tenantId: "tenant-a", creatorId: "user-a", title: "Secret", createdAt: 1 },
    ]);
    await expect(invoke(ctx, { kind: "assigned", paginationOpts: { numItems: 25, cursor: null } }))
      .resolves.toEqual({ page: [], isDone: true, continueCursor: "" });
    expect(calls).toHaveLength(0);
  });

  it("summarizes admin open tasks exactly from status-indexed tenant rows", async () => {
    const taskRows = [
      { _id: "todo", tenantId: "tenant-a", status: "todo", dueDate: "2000-01-01" },
      { _id: "progress", tenantId: "tenant-a", status: "in_progress" },
      { _id: "done", tenantId: "tenant-a", status: "done" },
      { _id: "foreign", tenantId: "tenant-b", status: "todo" },
    ];
    const { ctx, calls } = fixture("tenant_admin", taskRows);

    await expect(invokeDashboardSummary(ctx)).resolves.toMatchObject({
      available: true,
      openCount: 2,
      overdueCount: 1,
      byAssignee: [{ name: "Unassigned", open: 2, todo: 1, inProg: 1 }],
    });
    expect(calls.map((call) => call.index)).toEqual(["by_tenant_status", "by_tenant_status"]);
    expect(calls.every((call) => call.filters[0]?.[1] === "tenant-a")).toBe(true);
  });

  it("deduplicates a staff task visible through both assigned and created indexes", async () => {
    const taskRows = [
      { _id: "same-task", tenantId: "tenant-a", creatorId: "user-a", assigneeId: "user-a", status: "todo" },
      { _id: "foreign", tenantId: "tenant-b", creatorId: "user-a", status: "todo" },
      { _id: "done", tenantId: "tenant-a", creatorId: "user-a", status: "done" },
    ];
    const { ctx } = fixture("field_operator", taskRows);

    await expect(invokeDashboardSummary(ctx)).resolves.toMatchObject({
      available: true,
      openCount: 1,
      byAssignee: [{ name: "Operator", open: 1, todo: 1, inProg: 0 }],
    });
  });

  it("withholds dashboard task totals rather than scanning unbounded task history", async () => {
    const taskRows = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `task-${index}`, tenantId: "tenant-a", status: "todo",
    }));
    const { ctx, calls } = fixture("tenant_admin", taskRows);

    await expect(invokeDashboardSummary(ctx)).resolves.toEqual({
      available: false,
      openCount: 0,
      overdueCount: 0,
      byAssignee: [],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.numItems).toBe(1_001);
  });

  it("fails the legacy one-shot task list before enrichment above its compatibility cap", async () => {
    const taskRows = Array.from({ length: 101 }, (_, index) => ({
      _id: `task-${index}`, tenantId: "tenant-a", creatorId: "user-a",
      title: `Task ${index}`, status: "todo", priority: "low", createdAt: index,
    }));
    const { ctx, calls } = fixture("tenant_admin", taskRows);

    await expect(invokeLegacyList(ctx)).rejects.toThrow(/legacy response limit/);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.numItems).toBe(101);
  });
});
