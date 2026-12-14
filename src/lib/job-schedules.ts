/** Configurable background-job schedules (platform admin, Cron Jobs page). */
export const JOB_SCHEDULE_DEFAULTS = {
  aiMeterReading: { label: "AI meter uploads", intervalMinutes: 10 },
  whatsappRecovery: { label: "WhatsApp reminder recovery", intervalMinutes: 30 },
  jobLogPrune: { label: "Job log pruning", intervalMinutes: 60 },
} as const;

export type ScheduledJobKey = keyof typeof JOB_SCHEDULE_DEFAULTS;
export const SCHEDULED_JOB_KEYS = Object.keys(
  JOB_SCHEDULE_DEFAULTS,
) as ScheduledJobKey[];

export const MIN_INTERVAL_MINUTES = 1;
export const MAX_INTERVAL_MINUTES = 1440;

export function isValidInterval(n: number): boolean {
  return (
    Number.isInteger(n) &&
    n >= MIN_INTERVAL_MINUTES &&
    n <= MAX_INTERVAL_MINUTES
  );
}

export type ScheduleRow = {
  key: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt?: number;
};

/** Resolve the effective schedule for every job (defaults when no row). */
export function resolveSchedules(rows: ScheduleRow[]) {
  return SCHEDULED_JOB_KEYS.map((key) => {
    const row = rows.find((r) => r.key === key);
    return {
      key,
      intervalMinutes: row?.intervalMinutes ?? JOB_SCHEDULE_DEFAULTS[key].intervalMinutes,
      enabled: row?.enabled ?? true,
      lastRunAt: row?.lastRunAt,
    };
  });
}

/** A job is due once its interval has elapsed (5s slack for tick jitter). */
export function isDue(
  s: { intervalMinutes: number; enabled: boolean; lastRunAt?: number },
  now: number,
): boolean {
  if (!s.enabled) return false;
  if (s.lastRunAt === undefined) return true;
  return now - s.lastRunAt >= s.intervalMinutes * 60_000 - 5_000;
}
