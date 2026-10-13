import { describe, expect, it } from "vitest";
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  canCreateTasks,
  canSeeTask,
  canEditTask,
  canManageTask,
  shouldClearTaskAssignee,
  groupBoard,
  isOverdue,
  type TaskLike,
} from "../tasks";

const task = (over: Partial<TaskLike>): TaskLike => ({
  id: "t1",
  title: "Fix cabinet",
  status: "todo",
  priority: "medium",
  assigneeId: null,
  creatorId: "creator-1",
  dueDate: null,
  ...over,
});

describe("constants", () => {
  it("defines the jira-style statuses and priorities", () => {
    expect(TASK_STATUSES).toEqual(["todo", "in_progress", "done"]);
    expect(TASK_PRIORITIES).toEqual(["low", "medium", "high", "urgent"]);
  });
});

describe("canCreateTasks", () => {
  it("allows tenant admin and office operator only", () => {
    expect(canCreateTasks("tenant_admin")).toBe(true);
    expect(canCreateTasks("office_operator")).toBe(true);
    expect(canCreateTasks("field_operator")).toBe(false);
    expect(canCreateTasks("collector")).toBe(false);
    expect(canCreateTasks("customer")).toBe(false);
    expect(canCreateTasks(undefined)).toBe(false);
  });
});

describe("canSeeTask", () => {
  it("tenant admin sees every tenant task", () => {
    expect(canSeeTask(task({}), "tenant_admin", "admin-1")).toBe(true);
    expect(canSeeTask(task({}), "platform_admin", "admin-1")).toBe(true);
  });

  it("assignee sees their task", () => {
    expect(
      canSeeTask(task({ assigneeId: "op-9" }), "field_operator", "op-9"),
    ).toBe(true);
  });

  it("creator sees their task even when unassigned", () => {
    expect(
      canSeeTask(task({ assigneeId: null }), "office_operator", "creator-1"),
    ).toBe(true);
  });

  it("other staff cannot see tasks they are not part of", () => {
    expect(
      canSeeTask(task({ assigneeId: "op-9" }), "collector", "someone-else"),
    ).toBe(false);
  });
});

describe("canEditTask", () => {
  it("assignee can move status but not edit content", () => {
    const t = task({ assigneeId: "op-9" });
    expect(canEditTask(t, "field_operator", "op-9").status).toBe(true);
    expect(canEditTask(t, "field_operator", "op-9").details).toBe(false);
  });

  it("creator and admins can edit everything", () => {
    const t = task({ assigneeId: "op-9" });
    const creator = canEditTask(t, "office_operator", "creator-1");
    expect(creator.status).toBe(true);
    expect(creator.details).toBe(true);
    const admin = canEditTask(t, "tenant_admin", "admin-1");
    expect(admin.details).toBe(true);
  });

  it("unrelated users can do nothing", () => {
    const perms = canEditTask(task({}), "collector", "someone");
    expect(perms.status).toBe(false);
    expect(perms.details).toBe(false);
  });
});

describe("canManageTask", () => {
  it("only creator or admins can delete/reassign", () => {
    const t = task({ assigneeId: "op-9" });
    expect(canManageTask(t, "office_operator", "creator-1")).toBe(true);
    expect(canManageTask(t, "tenant_admin", "admin-1")).toBe(true);
    expect(canManageTask(t, "field_operator", "op-9")).toBe(false);
  });
});

describe("shouldClearTaskAssignee", () => {
  it("signals an explicit clear only when an existing assignment is removed", () => {
    expect(shouldClearTaskAssignee("field-1", "")).toBe(true);
    expect(shouldClearTaskAssignee(undefined, "")).toBe(false);
    expect(shouldClearTaskAssignee("field-1", "field-1")).toBe(false);
    expect(shouldClearTaskAssignee("field-1", "field-2")).toBe(false);
  });
});

describe("groupBoard", () => {
  it("groups tasks by status preserving order", () => {
    const tasks = [
      task({ id: "1", status: "todo" }),
      task({ id: "2", status: "done" }),
      task({ id: "3", status: "in_progress" }),
    ];
    const board = groupBoard(tasks);
    expect(board.todo.map((t) => t.id)).toEqual(["1"]);
    expect(board.in_progress.map((t) => t.id)).toEqual(["3"]);
    expect(board.done.map((t) => t.id)).toEqual(["2"]);
  });
});

describe("isOverdue", () => {
  it("is true when due date passed and not done", () => {
    expect(isOverdue(task({ dueDate: "2026-09-01" }), "2026-09-10")).toBe(true);
  });

  it("is false for done tasks even if late", () => {
    expect(
      isOverdue(task({ dueDate: "2026-09-01", status: "done" }), "2026-09-10"),
    ).toBe(false);
  });

  it("is false without a due date or when due today/tomorrow", () => {
    expect(isOverdue(task({ dueDate: null }), "2026-09-10")).toBe(false);
    expect(isOverdue(task({ dueDate: "2026-09-10" }), "2026-09-10")).toBe(false);
  });
});
