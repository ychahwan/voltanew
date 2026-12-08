import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import {
  CalendarClock,
  UserRound,
} from "lucide-react";
import { isOverdue, type TaskStatus } from "@/lib/tasks";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type TaskRow = FunctionReturnType<typeof api.tasks.listPage>["page"][number];
export type TemplateRow = FunctionReturnType<
  typeof api.tasks.templateDirectory
>[number];

export function Avatar({ name }: { name: string | null }) {
  const { t } = useLanguage();
  if (!name) {
    return (
      <span
        className="inline-flex size-6 items-center justify-center rounded-full border border-dashed text-muted-foreground"
        title={t("Unassigned")}
      >
        <UserRound className="size-3.5" />
      </span>
    );
  }
  return (
    <span
      title={name}
      className="inline-flex size-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function DueChip({ due, status }: { due?: string; status: TaskStatus }) {
  if (!due) return null;
  const overdue = isOverdue({ dueDate: due, status });
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs",
        overdue
          ? "font-semibold text-rose-600 dark:text-rose-400"
          : "text-muted-foreground",
      )}
    >
      <CalendarClock className="size-3" />
      {new Date(`${due}T00:00:00`).toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
      })}
    </span>
  );
}
