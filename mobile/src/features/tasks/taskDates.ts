import type { FunctionReturnType } from "convex/server";
import type { api } from "@/lib/api";
import type { UiColors } from "@/ui/theme";

/** Row shape of the paginated task feed (server injects names + image URL). */
export type TaskRow = FunctionReturnType<typeof api.tasks.listPage>["page"][number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parseLocalDay(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function shortDay(value: number): string {
  const date = new Date(value);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Due-date label. Compared in the DEVICE's local time so a task due "today"
 * never reads as overdue because the phone is behind a server timezone.
 */
export function dueLabel(task: TaskRow, color: UiColors): { text: string; tone: string; icon: "alert-circle" | "time-outline" | "checkmark-circle" } | null {
  if (!task.dueDate) return null;
  const due = parseLocalDay(task.dueDate);
  if (task.status === "done") {
    const doneAt = task.completedAt ? shortDay(task.completedAt) : (due ? `${MONTHS[due.getMonth()]} ${due.getDate()}` : null);
    return doneAt ? { text: `Done ${doneAt}`, tone: color.green, icon: "checkmark-circle" } : null;
  }
  if (!due) return null;
  const label = `${MONTHS[due.getMonth()]} ${due.getDate()}`;
  if (due.getTime() < startOfToday().getTime()) {
    return { text: `Overdue · ${label}`, tone: color.rose, icon: "alert-circle" };
  }
  return { text: `Due ${label}`, tone: color.amber, icon: "time-outline" };
}
