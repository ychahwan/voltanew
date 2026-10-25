/**
 * Pure notification draft builder for task events
 * (TDD: covered by taskNotifications.test.ts).
 *
 * Rules:
 * - created/assigned → notify the assignee (unless they are the actor)
 * - status moved → notify assignee + creator (unless they are the actor)
 * - the actor never notifies themself; no duplicate recipients
 */
export type TaskNotificationAction = "created" | "assigned" | "status";

export interface NotificationDraft<UserId extends string = string> {
  userId: UserId;
  type: string;
  title: string;
  body: string;
  link: string;
}

export interface TaskNotificationInput<UserId extends string = string> {
  action: TaskNotificationAction;
  taskId: string;
  taskTitle: string;
  actorId: UserId;
  actorName: string;
  assigneeId?: UserId | null;
  creatorId?: UserId;
  newStatus?: string; // for action === "status"
}

const STATUS_LABELS: Record<string, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  done: "Done",
};

export function taskNotificationDrafts<UserId extends string>(
  input: TaskNotificationInput<UserId>,
): NotificationDraft<UserId>[] {
  const { action, taskTitle, actorId, actorName, assigneeId, creatorId } = input;
  const drafts: NotificationDraft<UserId>[] = [];
  const seen = new Set<UserId>();
  const push = (
    userId: UserId | null | undefined,
    draft: Omit<NotificationDraft<UserId>, "userId">,
  ) => {
    if (!userId || userId === actorId || seen.has(userId)) return;
    seen.add(userId);
    drafts.push({ userId, ...draft });
  };

  const assignedBody = `${actorName} assigned you "${taskTitle}"`;
  const assignedDraft = {
    type: "task.assigned",
    title: "New task assigned",
    body: assignedBody,
    link: "/app/tasks",
  };

  if (action === "created" || action === "assigned") {
    push(assigneeId, assignedDraft);
    return drafts;
  }

  // action === "status"
  const statusLabel = STATUS_LABELS[input.newStatus ?? ""] ?? input.newStatus ?? "a new status";
  const movedDraft = {
    type: "task.status",
    title: "Task updated",
    body: `${actorName} moved "${taskTitle}" to ${statusLabel}`,
    link: "/app/tasks",
  };
  push(assigneeId, movedDraft);
  push(creatorId, movedDraft);
  return drafts;
}
