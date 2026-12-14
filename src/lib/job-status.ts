/**
 * Background-job status helpers (pure logic, unit-tested).
 *
 * Convex does not expose cron internals to app code, so the worker writes
 * one `jobLogs` row per run and these helpers turn those rows into the
 * status the Cron Jobs page shows: counts, health, durations, heartbeat.
 */

export type JobLogLevel = "info" | "success" | "warn" | "error";

export type JobLogRow = {
  level: JobLogLevel;
  createdAt: number;
};

export type JobStats = {
  total: number;
  success: number;
  failed: number;
  warned: number;
  lastRunAt?: number;
  lastLevel?: JobLogLevel;
};

/** A cron tick with nothing to do — the heartbeat — logs at most this often. */
export const IDLE_LOG_INTERVAL_MS = 60 * 60 * 1000;

/**
 * True when this tick should write the periodic idle heartbeat.
 * Jobs tick every ~10 minutes; we log "queue empty" roughly once per hour
 * (jittery by design — good enough for liveness, bounded table growth).
 */
export function shouldLogIdle(now: number, windowMs = 15 * 60_000): boolean {
  return now % IDLE_LOG_INTERVAL_MS < windowMs;
}

/** Rows must carry level + createdAt; anything else is ignored. */
export function computeJobStats(rows: JobLogRow[]): JobStats {
  let success = 0;
  let failed = 0;
  let warned = 0;
  let lastRunAt: number | undefined;
  let lastLevel: JobLogLevel | undefined;
  for (const r of rows) {
    if (r.level === "success") success++;
    else if (r.level === "error") failed++;
    else if (r.level === "warn") warned++;
    if (lastRunAt === undefined || r.createdAt > lastRunAt) {
      lastRunAt = r.createdAt;
      lastLevel = r.level;
    }
  }
  return {
    total: rows.length,
    success,
    failed,
    warned,
    lastRunAt,
    lastLevel,
  };
}

export type JobHealth = "healthy" | "stale" | "failing";

/** No heartbeat for this long → the job looks dead. */
export const STALE_AFTER_MS = 10 * 60 * 1000;

/**
 * Health of a one-per-minute style job from its log rows:
 *  - failing: the most recent run errored AND errors outnumber successes
 *  - stale:   no run (heartbeat included) within STALE_AFTER_MS
 *  - healthy: otherwise
 */
export function jobHealth(stats: JobStats, now: number): JobHealth {
  if (stats.total === 0) return "stale";
  if (stats.lastLevel === "error" && stats.failed > stats.success) return "failing";
  if (stats.lastRunAt === undefined || now - stats.lastRunAt > STALE_AFTER_MS) {
    return "stale";
  }
  return "healthy";
}

/** Human duration: 850ms / 1.2s / 2m 5s / 3m. Language-neutral. */
export function fmtDuration(ms: number): string {
  if (!isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = Math.round((ms % 60_000) / 1000);
  return s ? `${m}m ${s}s` : `${m}m`;
}

// ── Retention ────────────────────────────────────────────────────────────────

/** Keep at most this many newest rows per job (runs + heartbeats). */
export const RETAIN_PER_JOB = 500;
/** Drop rows older than this many days regardless of count. */
export const MAX_AGE_DAYS = 7;
/** Maximum sequential clear/purge requests issued by one UI interaction. */
export const MAX_LOG_CLEANUP_BATCHES = 20;

export type LogCleanupBatch = { removed: number; hasMore: boolean };

/** Run independently committed cleanup chunks, stopping before one UI action
 * can wait indefinitely. Callers can safely resume when `hasMore` is true. */
export async function runLogCleanupBatches(
  runBatch: () => Promise<LogCleanupBatch>,
): Promise<LogCleanupBatch> {
  let removed = 0;
  let hasMore = true;
  let batches = 0;
  while (hasMore && batches < MAX_LOG_CLEANUP_BATCHES) {
    const result = await runBatch();
    removed += result.removed;
    hasMore = result.hasMore;
    batches++;
  }
  return { removed, hasMore };
}

/**
 * Which row ids to delete for retention: everything beyond the newest
 * RETAIN_PER_JOB per job, plus anything older than MAX_AGE_DAYS.
 * Pure so the pruning plan is unit-testable before any db.delete runs.
 */
export function pruneOldLogs(
  rows: { id: string; job: string; createdAt: number }[],
  now: number,
): string[] {
  const cutoff = now - MAX_AGE_DAYS * 86_400_000;
  const perJob = new Map<string, number[]>();
  for (const r of rows) {
    const list = perJob.get(r.job) ?? [];
    list.push(r.createdAt);
    perJob.set(r.job, list);
  }
  const keepNewest = new Map<string, number>();
  for (const [job, times] of perJob) {
    times.sort((a, b) => b - a);
    keepNewest.set(job, times[RETAIN_PER_JOB - 1] ?? -Infinity);
  }
  return rows
    .filter((r) => r.createdAt < cutoff || r.createdAt < (keepNewest.get(r.job) ?? -Infinity))
    .map((r) => r.id);
}
