/**
 * Pure logic for the status-change → follow-up-task prompt (TDD: covered by
 * status-task.test.ts).
 *
 * When a cabinet / TV cable / switch changes status the UI offers a task:
 * - the tenant template bound to that status is used when one matches,
 * - a single match is preselected automatically (several → user picks),
 * - with no template at all the user can still create a plain follow-up
 *   task pointing at the device,
 * - the assignee defaults to the zone's field operator (resolved server-side
 *   by api.tasks.zoneFieldOperator); the user may reassign or skip.
 */

export interface TaskTemplateLike {
  _id: string;
  name: string;
  title: string;
  description?: string;
  priority: "low" | "medium" | "high" | "urgent";
  triggerStatus: string;
  defaultAssigneeId?: string;
}

export interface StaffLike {
  _id: string;
  name: string;
  phone?: string;
  role?: string;
}

/** Templates bound to the status that just changed (order preserved). */
export function matchingTemplates<T extends TaskTemplateLike>(
  templates: T[],
  status: string | undefined,
): T[] {
  if (!status) return [];
  return templates.filter((tpl) => tpl.triggerStatus === status);
}

/**
 * Which template the prompt acts on: an explicit user choice wins;
 * otherwise a single match is preselected; zero or multiple matches with
 * no choice yield null (the caller shows the picker or the plain-task form).
 */
export function pickTemplate<T extends TaskTemplateLike>(
  templateId: string,
  matching: T[],
): T | null {
  if (templateId) return matching.find((tpl) => tpl._id === templateId) ?? null;
  return matching.length === 1 ? matching[0] : null;
}

/** Title for the no-template fallback task. */
export function plainTaskTitle(entityLabel: string, status: string): string {
  return `Follow up: ${entityLabel} (${status})`;
}

/**
 * Interpolation args for the no-template fallback description. The sentence
 * lives in the i18n dictionary (with and without the {zone} placeholder);
 * this returns the variables either variant needs.
 */
export function plainTaskDescriptionArgs(
  entityLabel: string,
  status: string,
  zone?: string,
): { label: string; status: string; zone?: string } {
  return { label: entityLabel, status, zone };
}

/** English description for the no-template fallback task (tests + docs). */
export function plainTaskDescription(
  entityLabel: string,
  status: string,
  zone?: string,
): string {
  return zone
    ? `Auto-created after ${entityLabel} changed status to ${status} (zone ${zone}).`
    : `Auto-created after ${entityLabel} changed status to ${status}.`;
}

/** Staff picker options with a human-readable role hint. */
export function toStaffOptions(staff: StaffLike[]): {
  value: string;
  label: string;
  hint?: string;
}[] {
  return staff.map((s) => ({
    value: s._id,
    label: s.name,
    hint: s.role ? s.role.replace(/_/g, " ") : undefined,
  }));
}
