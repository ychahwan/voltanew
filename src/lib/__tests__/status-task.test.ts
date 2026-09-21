/**
 * Status→task prompt logic (TDD: covered by status-task.test.ts).
 * Pure rules extracted from StatusTaskPrompt: template matching, single-match
 * preselection, and the plain-task fallback copy.
 */
import { describe, expect, it } from "vitest";
import {
  matchingTemplates,
  pickTemplate,
  plainTaskDescription,
  plainTaskDescriptionArgs,
  plainTaskTitle,
  toStaffOptions,
  type TaskTemplateLike,
} from "@/lib/status-task";

const tpl = (over: Partial<TaskTemplateLike> = {}): TaskTemplateLike => ({
  _id: over._id ?? "t1",
  name: over.name ?? "Maintenance visit",
  title: over.title ?? "Inspect cabinet",
  priority: over.priority ?? "high",
  triggerStatus: over.triggerStatus ?? "maintenance",
  ...over,
});

describe("matchingTemplates", () => {
  it("selects only templates bound to the changed status", () => {
    const templates = [
      tpl({ _id: "a", triggerStatus: "maintenance" }),
      tpl({ _id: "b", triggerStatus: "offline" }),
      tpl({ _id: "c", triggerStatus: "maintenance" }),
    ];
    expect(matchingTemplates(templates, "maintenance").map((t) => t._id)).toEqual(["a", "c"]);
  });

  it("returns nothing for statuses with no bound template", () => {
    expect(matchingTemplates([tpl({ triggerStatus: "offline" })], "suspended")).toEqual([]);
  });

  it("returns nothing when the status is unknown/undefined", () => {
    expect(matchingTemplates([tpl()], undefined)).toEqual([]);
    expect(matchingTemplates([], "maintenance")).toEqual([]);
  });

  it("preserves the directory order (deterministic preselection)", () => {
    const templates = [
      tpl({ _id: "z", triggerStatus: "offline" }),
      tpl({ _id: "a", triggerStatus: "offline" }),
    ];
    expect(matchingTemplates(templates, "offline").map((t) => t._id)).toEqual(["z", "a"]);
  });
});

describe("pickTemplate", () => {
  const templates = [
    tpl({ _id: "a", triggerStatus: "maintenance" }),
    tpl({ _id: "b", triggerStatus: "maintenance" }),
  ];

  it("preselects automatically when exactly one template matches", () => {
    expect(pickTemplate("", [tpl({ _id: "only" })])?._id).toBe("only");
  });

  it("does not guess when several match and the user has not chosen", () => {
    expect(pickTemplate("", templates)).toBeNull();
  });

  it("honours an explicit user choice from the picker", () => {
    expect(pickTemplate("b", templates)?._id).toBe("b");
  });

  it("returns null for a stale choice that no longer matches", () => {
    expect(pickTemplate("x", templates)).toBeNull();
  });
});

describe("plain-task fallback copy", () => {
  it("builds a title that identifies the device and status", () => {
    expect(plainTaskTitle("Cabinet EL-1", "offline")).toBe(
      "Follow up: Cabinet EL-1 (offline)",
    );
  });

  it("mentions the zone in the description when known", () => {
    expect(
      plainTaskDescription("Switch SW-2", "suspended", "Zone A — North"),
    ).toBe("Auto-created after Switch SW-2 changed status to suspended (zone Zone A — North).");
  });

  it("omits the zone clause when the device has no zone", () => {
    expect(plainTaskDescription("Switch SW-2", "suspended")).toBe(
      "Auto-created after Switch SW-2 changed status to suspended.",
    );
  });

  it("description args feed both i18n sentence variants", () => {
    expect(plainTaskDescriptionArgs("X", "offline", "Z")).toEqual({
      label: "X",
      status: "offline",
      zone: "Z",
    });
    expect(plainTaskDescriptionArgs("X", "offline")).toEqual({
      label: "X",
      status: "offline",
      zone: undefined,
    });
  });
});

describe("toStaffOptions", () => {
  it("maps staff to combobox options with readable role hints", () => {
    expect(
      toStaffOptions([
        { _id: "u1", name: "Ali", role: "field_operator" },
        { _id: "u2", name: "Sara" },
      ]),
    ).toEqual([
      { value: "u1", label: "Ali", hint: "field operator" },
      { value: "u2", label: "Sara", hint: undefined },
    ]);
  });
});
