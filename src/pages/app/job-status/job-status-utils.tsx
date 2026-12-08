import type { FunctionReturnType } from "convex/server";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { api } from "@/convex/_generated/api";

export type JobView = FunctionReturnType<typeof api.jobLogs.jobStatus>["jobs"][number];
export type LogView = FunctionReturnType<typeof api.jobLogs.jobStatus>["logs"][number];

export const HEALTH_STYLES: Record<JobView["health"], string> = {
  healthy:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  stale:
    "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  failing: "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-300",
};

export const LEVEL_STYLES: Record<LogView["level"], string> = {
  info: "border-primary/25 bg-primary/10 text-primary",
  success: HEALTH_STYLES.healthy,
  warn: HEALTH_STYLES.stale,
  error: HEALTH_STYLES.failing,
};

export const HEALTH_ICONS = { healthy: CheckCircle2, stale: Clock, failing: XCircle };

/** ms since epoch → "12s ago" style, language-neutral. */
export function ago(ms: number, now: number): string {
  const d = Math.max(0, now - ms);
  if (d < 60_000) return `${Math.floor(d / 1000)}s`;
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  return `${Math.floor(d / 86_400_000)}d`;
}
