import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { friendlyError } from "@/lib/auth-error";
import { useLanguage } from "@/lib/i18n";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export function PlatformEventLogging() {
  const { t } = useLanguage();
  const settings = useQuery(api.platform.eventLoggingSettings, {});
  const setEnabled = useMutation(api.platform.setEventLoggingEnabled);
  const [saving, setSaving] = useState(false);

  const changeEnabled = async (enabled: boolean) => {
    setSaving(true);
    try {
      await setEnabled({ enabled });
      toast.success(t(enabled ? "Event recording enabled" : "Event recording disabled"));
    } catch (error) {
      toast.error(friendlyError(error, t("Could not update event recording")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="card-layered rounded-2xl">
      <CardHeader>
        <CardTitle className="text-base">{t("Platform event logging")}</CardTitle>
        <CardDescription>
          {t("Control whether new activity and audit events are recorded across all workspaces. Existing events are kept.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-4">
        <div className="space-y-1">
          <Label htmlFor="platform-event-logging">{t("Record new events")}</Label>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {settings === undefined
              ? t("Loading event logging setting…")
              : settings.eventsEnabled
                ? t("Enabled for all workspaces")
                : t("Disabled for all workspaces")}
          </p>
        </div>
        <Switch
          id="platform-event-logging"
          aria-label={t("Record new events")}
          checked={settings?.eventsEnabled ?? true}
          disabled={settings === undefined || saving}
          onCheckedChange={changeEnabled}
        />
      </CardContent>
    </Card>
  );
}
