import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";
import {
  JOB_SCHEDULE_DEFAULTS,
  isValidInterval,
  MAX_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  type ScheduledJobKey,
} from "@/lib/job-schedules";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

type Row = { key: string; intervalMinutes: number; enabled: boolean };

function ScheduleRow({ row }: { row: Row }) {
  const { t } = useLanguage();
  const setSchedule = useMutation(api.jobSchedules.set);
  const [minutes, setMinutes] = useState(String(row.intervalMinutes));
  const [enabled, setEnabled] = useState(row.enabled);
  const [saving, setSaving] = useState(false);

  const parsed = Number(minutes);
  const valid = minutes.trim() !== "" && isValidInterval(parsed);
  const dirty = parsed !== row.intervalMinutes || enabled !== row.enabled;
  const label =
    JOB_SCHEDULE_DEFAULTS[row.key as ScheduledJobKey]?.label ?? row.key;
  const inputId = `schedule-${row.key}`;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <div className="min-w-0 flex-1 basis-48">
        <label htmlFor={inputId} className="text-sm font-medium">
          {t(label)}
        </label>
      </div>
      <Switch
        checked={enabled}
        onCheckedChange={setEnabled}
        aria-label={t("Enabled")}
      />
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={MIN_INTERVAL_MINUTES}
          max={MAX_INTERVAL_MINUTES}
          step={1}
          value={minutes}
          aria-invalid={!valid}
          onChange={(e) => setMinutes(e.target.value)}
          className="w-24"
        />
        <span className="text-sm text-muted-foreground">{t("minutes")}</span>
      </div>
      <Button
        size="sm"
        disabled={!valid || !dirty || saving}
        onClick={async () => {
          setSaving(true);
          try {
            await setSchedule({
              key: row.key,
              intervalMinutes: parsed,
              enabled,
            });
            toast.success(t("Schedule saved"));
          } catch (e) {
            toast.error(friendlyError(e, t("failed")));
          } finally {
            setSaving(false);
          }
        }}
      >
        {t("Save")}
      </Button>
    </div>
  );
}

/** Platform-admin-only editor for background-job intervals. */
export function JobSchedules() {
  const { t } = useLanguage();
  const rows = useQuery(api.jobSchedules.list, {});
  if (!rows) return null;
  return (
    <Card className="card-flat min-w-0 gap-4 rounded-xl py-4">
      <CardHeader className="px-4 sm:px-5">
        <CardTitle className="text-base">{t("Job schedules")}</CardTitle>
        <CardDescription>
          {t(
            "How often each background job runs (1–1440 minutes). Shorter intervals increase database usage.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 px-4 sm:px-5">
        {rows.map((r) => (
          <ScheduleRow
            key={`${r.key}:${r.intervalMinutes}:${r.enabled}`}
            row={r}
          />
        ))}
      </CardContent>
    </Card>
  );
}
