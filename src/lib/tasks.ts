/**
 * Pure task helpers (TDD: covered by tasks.test.ts).
 *
 * A Jira-lite model: tasks are created by tenant admin / office operator,
 * assigned to any staff member, and visible only to the assignee, the
 * creator, and tenant admins.
 */
export const TASK_STATUSES = ["todo", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  done: "Done",
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  urgent: "Urgent",
};

/** Tailwind classes per priority badge, matching the app's status language. */
export const PRIORITY_STYLE: Record<TaskPriority, string> = {
  low: "bg-slate-100 text-slate-700 dark:bg-slate-900 dark:text-slate-300",
  medium: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  high: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  urgent: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
};

export interface TaskLike {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId?: string | null; // undefined (Convex optional) or null (unassigned)
  creatorId: string;
  dueDate?: string | null; // ISO date
}

/**
 * Who can see a task:
 * - tenant admin / platform admin: every task in the tenant
 * - the assignee: their own tasks
 * - the creator: tasks they created
 * - nobody else (even other staff)
 */
export function canSeeTask(
  task: Pick<TaskLike, "assigneeId" | "creatorId">,
  role: string | undefined,
  userId: string,
): boolean {
  if (role === "tenant_admin" || role === "platform_admin") return true;
  return task.assigneeId === userId || task.creatorId === userId;
}

export interface TaskEditPermissions {
  /** move the task between statuses (assignee, creator, admins) */
  status: boolean;
  /** edit title/description/priority/assignee/due date (creator, admins) */
  details: boolean;
}

export function canEditTask(
  task: Pick<TaskLike, "assigneeId" | "creatorId">,
  role: string | undefined,
  userId: string,
): TaskEditPermissions {
  if (role === "tenant_admin" || role === "platform_admin") {
    return { status: true, details: true };
  }
  const isAssignee = task.assigneeId === userId;
  const isCreator = task.creatorId === userId;
  return { status: isAssignee || isCreator, details: isCreator };
}

/** Who can delete or reassign a task: creator or tenant admins. */
export function canManageTask(
  task: Pick<TaskLike, "assigneeId" | "creatorId">,
  role: string | undefined,
  userId: string,
): boolean {
  if (role === "tenant_admin" || role === "platform_admin") return true;
  return task.creatorId === userId;
}

/** Only tenant admin + office operator can create/assign tasks. */
export function canCreateTasks(role: string | undefined): boolean {
  return role === "tenant_admin" || role === "office_operator";
}

/** Explicitly signal an unassignment; Convex optional args omit `undefined`. */
export function shouldClearTaskAssignee(
  currentAssigneeId: string | undefined,
  nextAssigneeId: string,
): boolean {
  return Boolean(currentAssigneeId && !nextAssigneeId);
}

/** Group tasks into board columns in canonical order. */
export function groupBoard<T extends Pick<TaskLike, "status">>(
  tasks: T[],
): Record<TaskStatus, T[]> {
  const board: Record<TaskStatus, T[]> = { todo: [], in_progress: [], done: [] };
  for (const t of tasks) board[t.status]?.push(t);
  return board;
}

/** A task is overdue when its due date passed and it isn't done. */
export function isOverdue(
  task: Pick<TaskLike, "dueDate" | "status">,
  today = new Date().toISOString().slice(0, 10),
): boolean {
  if (!task.dueDate || task.status === "done") return false;
  return task.dueDate < today;
}
