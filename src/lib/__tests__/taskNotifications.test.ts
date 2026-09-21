import { describe, expect, it } from "vitest";
import { taskNotificationDrafts } from "../taskNotifications";

describe("taskNotificationDrafts", () => {
  const base = {
    taskId: "t1",
    taskTitle: "Replace burnt switch SW-002",
    actorId: "admin-1",
    actorName: "Sara Admin",
    creatorId: "admin-1",
  };

  it("notifies the assignee when a task is created for them", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      action: "created",
      assigneeId: "op-9",
    });
    expect(drafts).toEqual([
      {
        userId: "op-9",
        type: "task.assigned",
        title: "New task assigned",
        body: 'Sara Admin assigned you "Replace burnt switch SW-002"',
        link: "/app/tasks",
      },
    ]);
  });

  it("returns nothing when the creator assigns themself", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      action: "created",
      assigneeId: "admin-1",
    });
    expect(drafts).toEqual([]);
  });

  it("returns nothing for an unassigned created task", () => {
    expect(
      taskNotificationDrafts({ ...base, action: "created", assigneeId: null }),
    ).toEqual([]);
  });

  it("on status move notifies assignee and creator, excluding the actor", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      action: "status",
      newStatus: "in_progress",
      assigneeId: "op-9",
      creatorId: "office-3",
    });
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toEqual({
      userId: "op-9",
      type: "task.status",
      title: "Task updated",
      body: 'Sara Admin moved "Replace burnt switch SW-002" to In Progress',
      link: "/app/tasks",
    });
    expect(drafts[1].userId).toBe("office-3");
  });

  it("does not duplicate when actor is the assignee (creator still notified)", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      actorId: "op-9",
      actorName: "Omar Field",
      action: "status",
      newStatus: "done",
      assigneeId: "op-9",
      creatorId: "office-3",
    });
    expect(drafts.map((d) => d.userId)).toEqual(["office-3"]);
  });

  it("does not notify when the actor is the only stakeholder", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      actorId: "op-9",
      action: "status",
      newStatus: "done",
      assigneeId: "op-9",
      creatorId: "op-9",
    });
    expect(drafts).toEqual([]);
  });

  it("notifies the new assignee on reassignment, not the old one", () => {
    const drafts = taskNotificationDrafts({
      ...base,
      action: "assigned",
      assigneeId: "collector-7",
    });
    expect(drafts).toEqual([
      {
        userId: "collector-7",
        type: "task.assigned",
        title: "New task assigned",
        body: 'Sara Admin assigned you "Replace burnt switch SW-002"',
        link: "/app/tasks",
      },
    ]);
  });
});
