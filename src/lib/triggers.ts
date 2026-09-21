/**
 * Task-template trigger metadata (UI helper, mirrors TEMPLATE_TRIGGERS in
 * convex/tasks.ts).
 *
 * Two different vocabularies exist across devices, which is why a flat list
 * confuses admins:
 * - Cabinets switch between: operational / maintenance / offline
 * - TV cables & switches switch between: active / suspended / archived
 *
 * Grouping the picker by device family answers "which status belongs to
 * which device?" without anyone having to guess.
 */

export type TriggerFamily = "cabinet" | "network";

export interface TriggerMeta {
  value: string;
  /** Human label, e.g. "Maintenance" instead of raw "maintenance". */
  label: string;
  /** Short explanation shown under the picker when selected. */
  hint: string;
}

export const TRIGGER_GROUPS: {
  family: TriggerFamily;
  /** Label of the devices this vocabulary applies to. */
  devices: string;
  triggers: TriggerMeta[];
}[] = [
  {
    family: "cabinet",
    devices: "Cabinets (TV & electricity)",
    triggers: [
      {
        value: "operational",
        label: "Operational",
        hint: "A cabinet was marked operational.",
      },
      {
        value: "maintenance",
        label: "Maintenance",
        hint: "A cabinet was flagged for maintenance.",
      },
      {
        value: "offline",
        label: "Offline",
        hint: "A cabinet went offline (e.g. power cut).",
      },
    ],
  },
  {
    family: "network",
    devices: "TV cables & switches",
    triggers: [
      {
        value: "active",
        label: "Active",
        hint: "A TV cable or switch was set to active.",
      },
      {
        value: "suspended",
        label: "Suspended",
        hint: "A TV cable or switch was suspended (e.g. unpaid bills).",
      },
      {
        value: "archived",
        label: "Archived",
        hint: "A TV cable or switch was archived (disconnected).",
      },
    ],
  },
];

/** Flat list of every valid trigger value. */
export const ALL_TRIGGERS = TRIGGER_GROUPS.flatMap((g) => g.triggers);

/** Find metadata for a trigger value (falls back to a raw-value entry). */
export function triggerMeta(value: string): TriggerMeta {
  return (
    ALL_TRIGGERS.find((t) => t.value === value) ?? {
      value,
      label: value,
      hint: `A device was set to “${value}”.`,
    }
  );
}

/** "Cabinets · Maintenance" style label used in list rows. */
export function triggerSummary(value: string): string {
  const group = TRIGGER_GROUPS.find((g) =>
    g.triggers.some((t) => t.value === value),
  );
  if (!group) return value;
  return `${group.devices.split(" (")[0]} · ${triggerMeta(value).label}`;
}
