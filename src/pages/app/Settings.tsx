import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { SettingsForm, type Settings } from "./settings/settings-form";

function isEditableSettings(
  settings: NonNullable<FunctionReturnType<typeof api.settings.get>>,
): settings is Settings {
  // The admin projection includes the URL hint even when aiProvider is absent.
  return "openaiBaseUrl" in settings;
}

export default function SettingsPage() {
  const settingsResult = useQuery(api.settings.get, {});
  const zoneStaffData = useQuery(api.settings.zoneStaff, {});
  const settings: Settings | null | undefined =
    settingsResult === undefined
      ? undefined
      : settingsResult && isEditableSettings(settingsResult)
        ? settingsResult
        : null;

  return (
    <SettingsForm
      key={settings?._id ?? (settings === undefined ? "loading" : "empty")}
      settings={settings}
      zoneStaffData={zoneStaffData}
    />
  );
}
