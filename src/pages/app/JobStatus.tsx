import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Activity,
  CheckCircle2,
  Clock,
  ListFilter,
  PlayCircle,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import {
  fmtDuration,
  IDLE_LOG_INTERVAL_MS,
  runLogCleanupBatches,
  STALE_AFTER_MS,
} from "@/lib/job-status";
import { appPageContainerClass } from "@/lib/app-shell-layout";

type JobView = FunctionReturnType<typeof api.jobLogs.jobStatus>["jobs"][number];
type LogView = FunctionReturnType<typeof api.jobLogs.jobStatus>["logs"][number];

const HEALTH_STYLES: Record<JobView["health"], string> = {
  healthy:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  stale:
    "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  failing: "border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-300",
};

const LEVEL_STYLES: Record<LogView["level"], string> = {
  info: "border-primary/25 bg-primary/10 text-primary",
  success: HEALTH_STYLES.healthy,
  warn: HEALTH_STYLES.stale,
  error: HEALTH_STYLES.failing,
};

const HEALTH_ICONS = { healthy: CheckCircle2, stale: Clock, failing: XCircle };

/** ms since epoch → "12s ago" style, language-neutral. */
function ago(ms: number, now: number): string {
  const d = Math.max(0, now - ms);
  if (d < 60_000) return `${Math.floor(d / 1000)}s`;
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  return `${Math.floor(d / 86_400_000)}d`;
}

export default function JobStatus() {
  const { t, dir } = useLanguage();
  const data = useQuery(api.jobLogs.jobStatus, {});
  const processNow = useAction(api.aiReading.processNow);
  const deleteLog = useMutation(api.jobLogs.deleteLog);
  const clearJob = useMutation(api.jobLogs.clearJob);
  const purgeAll = useMutation(api.jobLogs.purgeAll);

  const [jobFilter, setJobFilter] = useState<string>("all");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [purging, setPurging] = useState(false);
  const [clearingJob, setClearingJob] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const jobs: JobView[] = data?.jobs ?? [];
  const logs: LogView[] = data?.logs ?? [];
  // The query supplies the authoritative render timestamp. While it is still
  // loading there are no rows to format, so keep the render deterministic.
  const now = data?.now ?? 0;

  const filtered = logs.filter((l) => {
    if (jobFilter !== "all" && l.job !== jobFilter) return false;
    if (levelFilter !== "all" && l.level !== levelFilter) return false;
    if (
      search &&
      !`${l.message} ${l.detail ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase())
    )
      return false;
    return true;
  });

  const withLogs = jobs.filter((j) => j.total > 0);

  return (
    <div className={appPageContainerClass} dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight lg:text-[30px] lg:leading-9">
            {t("Cron Jobs")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("Background workers — status, logs and history.")}
          </p>
        </div>
        <div role="status">
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/25 bg-primary/10 text-primary"
          >
            <Activity aria-hidden="true" className="size-3.5" />
            {data ? t("live") : t("Loading…")}
          </Badge>
        </div>
      </div>

      {/* Job cards */}
      {data === undefined ? (
        <div className="grid gap-4 lg:grid-cols-2" aria-hidden="true">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-4">
          {jobs.map((j) => {
            const HealthIcon = HEALTH_ICONS[j.health];
            return (
              <Card
                key={j.id}
                className="card-flat min-w-0 gap-4 rounded-xl py-4"
              >
                <CardHeader className="px-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="break-words text-base">
                        <bdi>{j.id}</bdi>
                      </CardTitle>
                      <CardDescription className="mt-1 flex items-start gap-1.5">
                        <Clock
                          aria-hidden="true"
                          className="mt-0.5 size-3.5 shrink-0"
                        />
                        <bdi>{j.schedule}</bdi>
                      </CardDescription>
                    </div>
                    <Badge
                      variant="outline"
                      className={HEALTH_STYLES[j.health]}
                    >
                      <HealthIcon aria-hidden="true" />
                      {t(j.health)}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 px-4 sm:px-5">
                  <dl className="grid grid-cols-3 divide-x divide-border rounded-lg border bg-muted/40 rtl:divide-x-reverse">
                    {[
                      { label: t("success"), value: j.success },
                      { label: t("warnings"), value: j.warned },
                      { label: t("failed"), value: j.failed },
                    ].map(({ label, value }) => (
                      <div key={label} className="min-w-0 px-2.5 py-2 sm:px-3">
                        <dt className="break-words text-xs text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="text-lg font-semibold tabular-nums">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>
                      {j.lastRunAt
                        ? t("Last run {ago} ago", {
                            ago: ago(j.lastRunAt, now),
                          })
                        : t("No runs recorded yet")}
                    </span>
                    {j.id === "aiMeterReading" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5 border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
                        disabled={runningNow}
                        onClick={async () => {
                          setRunningNow(true);
                          try {
                            await processNow({});
                            toast.success(t("Processing started"));
                          } catch (e) {
                            toast.error(friendlyError(e, t("failed")));
                          } finally {
                            setRunningNow(false);
                          }
                        }}
                      >
                        <PlayCircle className="size-3.5" />
                        {t("Process now")}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Log viewer */}
      <Card className="card-flat min-w-0 gap-4 rounded-xl py-4">
        <CardHeader className="px-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">{t("Recent runs")}</CardTitle>
              <CardDescription>
                {t("Latest {count} entries", { count: logs.length })}
                {" · "}
                {t("idle heartbeat every {min} min", {
                  min: Math.round(IDLE_LOG_INTERVAL_MS / 60000),
                })}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="min-w-0 space-y-3 px-4 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/35 p-2.5">
            <Select value={jobFilter} onValueChange={setJobFilter}>
              <SelectTrigger
                className="w-full bg-background sm:w-40"
                aria-label={t("Filter by job")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All jobs")}</SelectItem>
                {jobs.map((j) => (
                  <SelectItem key={j.id} value={j.id}>
                    {j.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={levelFilter} onValueChange={setLevelFilter}>
              <SelectTrigger
                className="w-full bg-background sm:w-36"
                aria-label={t("Filter by level")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All levels")}</SelectItem>
                <SelectItem value="info">info</SelectItem>
                <SelectItem value="success">success</SelectItem>
                <SelectItem value="warn">warn</SelectItem>
                <SelectItem value="error">error</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative min-w-0 basis-full sm:min-w-48 sm:flex-1 sm:basis-auto">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("Search logs…")}
                aria-label={t("Search logs")}
                className="bg-background ps-9"
              />
            </div>
            {confirmPurge ? (
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  size="sm"
                  variant="destructive"
                  className="h-8 text-xs"
                  disabled={purging}
                  onClick={async () => {
                    setPurging(true);
                    let removed = 0;
                    try {
                      const result = await runLogCleanupBatches(async () => {
                        const batch = await purgeAll({});
                        removed += batch.removed;
                        return batch;
                      });
                      if (result.hasMore) {
                        toast.success(
                          t(
                            "Deleted {count} logs. More remain; run again to continue.",
                            { count: result.removed },
                          ),
                        );
                      } else {
                        toast.success(t("All logs deleted"));
                        setConfirmPurge(false);
                      }
                    } catch (e) {
                      toast.error(
                        removed > 0
                          ? t(
                              "Deleted {count} logs before cleanup stopped. Run again to continue.",
                              { count: removed },
                            )
                          : friendlyError(e, t("Delete failed")),
                      );
                    } finally {
                      setPurging(false);
                    }
                  }}
                >
                  {t("Confirm purge")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs"
                  onClick={() => setConfirmPurge(false)}
                >
                  {t("Cancel")}
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive"
                onClick={() => setConfirmPurge(true)}
              >
                <Trash2 className="size-3.5" />
                {t("Purge all logs")}
              </Button>
            )}
          </div>
          {withLogs.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {withLogs.map((j) => (
                <Button
                  key={j.id}
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1.5 text-xs text-muted-foreground"
                  disabled={clearingJob === j.id}
                  onClick={async () => {
                    setClearingJob(j.id);
                    let removed = 0;
                    try {
                      const result = await runLogCleanupBatches(async () => {
                        const batch = await clearJob({ job: j.id });
                        removed += batch.removed;
                        return batch;
                      });
                      toast.success(
                        result.hasMore
                          ? t(
                              "Deleted {count} logs. More remain; run again to continue.",
                              { count: result.removed },
                            )
                          : t("Job log cleared"),
                      );
                    } catch (e) {
                      toast.error(
                        removed > 0
                          ? t(
                              "Deleted {count} logs before cleanup stopped. Run again to continue.",
                              { count: removed },
                            )
                          : friendlyError(e, t("Delete failed")),
                      );
                    } finally {
                      setClearingJob(null);
                    }
                  }}
                >
                  <Trash2 className="size-3" />
                  {t("Clear {job}", { job: j.id })}
                </Button>
              ))}
            </div>
          )}

          {data === undefined ? (
            <div className="space-y-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : filtered.length === 0 ? (
            <div
              className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground"
              role="status"
            >
              <ListFilter aria-hidden="true" className="size-5" />
              {t("No log entries match the current filters.")}
            </div>
          ) : (
            <Table
              className="min-w-[40rem]"
              containerClassName="max-h-[36rem] overflow-y-auto overscroll-contain rounded-lg border"
            >
              <TableHeader className="sticky top-0 z-10 bg-muted text-muted-foreground">
                <TableRow>
                  <TableHead className="w-[110px]">{t("When")}</TableHead>
                  <TableHead className="w-[80px]">{t("Level")}</TableHead>
                  <TableHead>{t("Job")}</TableHead>
                  <TableHead>{t("Message")}</TableHead>
                  <TableHead className="w-[90px]">{t("Duration")}</TableHead>
                  <TableHead className="w-[50px]">
                    <span className="sr-only">{t("Actions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((l) => (
                  <TableRow key={l._id}>
                    <TableCell className="text-muted-foreground text-xs tabular-nums">
                      <time
                        dateTime={new Date(l.createdAt).toISOString()}
                        title={new Date(l.createdAt).toLocaleString()}
                      >
                        <bdi>{ago(l.createdAt, now)}</bdi>
                      </time>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-xs uppercase ${LEVEL_STYLES[l.level]}`}
                      >
                        {l.level}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <bdi>{l.job}</bdi>
                    </TableCell>
                    <TableCell className="max-w-[380px]">
                      <div className="truncate text-sm" title={l.message}>
                        {l.message}
                      </div>
                      {l.detail && (
                        <div
                          className="text-muted-foreground truncate text-xs"
                          title={l.detail}
                        >
                          {l.detail}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs tabular-nums">
                      {l.durationMs !== undefined
                        ? fmtDuration(l.durationMs)
                        : "—"}
                    </TableCell>
                    <TableCell>
                      {l.canDelete && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-muted-foreground hover:text-destructive"
                          aria-label={t("Delete this log")}
                          title={t("Delete this log")}
                          disabled={deletingId === l._id}
                          onClick={async () => {
                            setDeletingId(l._id);
                            try {
                              await deleteLog({ id: l._id });
                              toast.success(t("Log deleted"));
                            } catch (e) {
                              toast.error(friendlyError(e, t("Delete failed")));
                            } finally {
                              setDeletingId(null);
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="size-3.5 text-emerald-500" /> {t("healthy")}{" "}
          = {t("recent activity, no failures")}
        </span>
        <span className="flex items-center gap-1.5">
          <Clock className="size-3.5 text-amber-500" /> {t("stale")} ={" "}
          {t("no activity for {min}+ min", {
            min: Math.round(STALE_AFTER_MS / 60000),
          })}
        </span>
        <span className="flex items-center gap-1.5">
          <XCircle className="size-3.5 text-red-500" /> {t("failing")} ={" "}
          {t("recent errors outnumber successes")}
        </span>
      </p>
    </div>
  );
}
