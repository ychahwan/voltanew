import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";

export type Client = FunctionReturnType<
  typeof api.clients.directoryPage
>["page"][number];

export const STATUS_STYLE: Record<string, string> = {
  active:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  suspended:
    "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  archived: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};
export const CLIENT_STATUSES = ["active", "suspended", "archived"] as const;
