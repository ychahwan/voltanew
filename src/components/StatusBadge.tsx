import { Archive } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const GREEN = "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
const AMBER = "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300";
const RED = "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300";
const BLUE = "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300";
const VIOLET = "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300";
const GRAY = "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400";

const STATUS_STYLE: Record<string, string> = {
  operational: GREEN,
  active: GREEN,
  paid: GREEN,
  approved: GREEN,
  done: GREEN,
  maintenance: AMBER,
  suspended: AMBER,
  pending: AMBER,
  offline: RED,
  rejected: RED,
  failed: RED,
  open: BLUE,
  processing: BLUE,
  draft: VIOLET,
  review: VIOLET,
  void: GRAY,
  archived:
    "border border-amber-400 bg-amber-100 text-amber-950 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200",
};

/** Single status pill shared by every screen so colors and sizing stay consistent. */
export function StatusBadge({
  status,
  prominent = false,
}: {
  status: string;
  prominent?: boolean;
}) {
  const { t } = useLanguage();
  const key = status.toLowerCase();
  const isArchived = key === "archived";

  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold leading-none",
        STATUS_STYLE[key] ?? "bg-muted text-muted-foreground",
        isArchived && "uppercase tracking-wide",
        isArchived &&
          prominent &&
          "gap-2 rounded-lg border-2 border-amber-500 bg-amber-100 px-3 py-2 text-sm font-bold shadow-sm dark:border-amber-500 dark:bg-amber-950 dark:text-amber-100",
      )}
    >
      {isArchived && (
        <Archive className={cn("size-3.5", prominent && "size-4")} aria-hidden="true" />
      )}
      {t(status)}
    </span>
  );
}
